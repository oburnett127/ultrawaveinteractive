// Docker-capable, disposable-only release gate. No deployment or registry push.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const {run,root,cleanContext,startBlogFixture}=require('./release-tools.cjs');
const productionConfig=require('../tests/helpers/production-config.cjs');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
  if(process.versions.node.split('.')[0]!=='24')throw new Error('Release verification requires Node 24.x');
  run('docker',['info'],{capture:true}); // mandatory here; unit tests may skip Docker
  const startingDiff=run('git',['diff','--binary'],{capture:true});
  const id='uw-release-'+randomUUID().slice(0,8), containers=[], images=[];
  let network=false,context,fixture;
  const mysqlDir='/tmp/commit4-mysql',redisDir='/tmp/commit3-security';
  // Never reuse another developer's services or data at the historical test paths.
  for(const dir of [mysqlDir,redisDir]) if(fs.existsSync(dir)) throw new Error('Disposable socket directories already exist; use a fresh runner or separately clean up your own test services.');
  const docker=(args,opts)=>run('docker',args,opts);
  async function waitFor(check){for(let n=0;n<90;n++){if(check())return;await pause(1000);}throw new Error('Disposable service did not become ready');}
  function launch(name,args){containers.push(name);docker(['run','--detach','--name',name,...args]);}
  try{
    for(const dir of [mysqlDir,redisDir]){fs.mkdirSync(dir);fs.chmodSync(dir,0o777);}
    docker(['network','create','--internal',id]);network=true;
    launch(id+'-mysql',['--network',id,'--network-alias','mysql','-e','MYSQL_ALLOW_EMPTY_PASSWORD=yes','-e','MYSQL_DATABASE=release_safeguards_test','--mount',`type=bind,src=${mysqlDir},dst=/socket`,'mysql:8.4.11','--socket=/socket/mysql.sock']);
    launch(id+'-redis',['--network',id,'--network-alias','redis','--mount',`type=bind,src=${redisDir},dst=/socket`,'redis:8.0.5-bookworm','redis-server','--unixsocket','/socket/redis.sock','--unixsocketperm','777','--save','','--appendonly','no']);
    await waitFor(()=>spawnSync('docker',['exec',id+'-mysql','mysqladmin','--socket=/socket/mysql.sock','-uroot','ping'],{stdio:'ignore'}).status===0);
    await waitFor(()=>spawnSync('docker',['exec',id+'-redis','redis-cli','ping'],{stdio:'ignore'}).status===0);
    docker(['exec',id+'-mysql','mysql','--socket=/socket/mysql.sock','-uroot','-e','CREATE DATABASE account_security_test; CREATE DATABASE payment_integrity_test; CREATE DATABASE release_smoke_test; CREATE DATABASE capture_integrity_test; CREATE DATABASE operations_test;']);
    const db=name=>`mysql://root@localhost/${name}?socket=${mysqlDir}/mysql.sock`;
    const env={...process.env,SECURITY_TEST_REDIS_SOCKET:redisDir+'/redis.sock',ACCOUNT_TEST_DATABASE_URL:db('account_security_test'),PAYMENT_TEST_DATABASE_URL:db('payment_integrity_test'),RELEASE_TEST_DATABASE_URL:db('release_safeguards_test'),CAPTURE_TEST_DATABASE_URL:db('capture_integrity_test'),OPERATIONS_TEST_DATABASE_URL:db('operations_test'),OPERATIONS_FRONTEND:'1'};
    run('npm',['run','prisma:generate','--workspace','backend'],{env:{...env,DATABASE_URL:db('release_safeguards_test')}});
    for(const name of ['account_security_test','payment_integrity_test','capture_integrity_test','operations_test'])run('npm',['run','prisma:migrate','--workspace','backend'],{env:{...env,NODE_ENV:'production',DATABASE_URL:db(name)}});
    run('npm',['run','lint','--workspace','backend'],{env});
    run('npm',['run','lint','--workspace','frontend'],{env});
    run('npm',['test','--workspace','backend'],{env});
    run('npm',['test','--workspace','frontend'],{env});
    fixture=await startBlogFixture();
    require('../lib/deploymentConfig.cjs').validateDeploymentConfig(productionConfig(), fixture.env);
    run('npm',['run','build','--workspace','frontend'],{env:{...env,...fixture.env}});
    context=cleanContext();
    const sentinel='UW_SYNTHETIC_SECRET_'+randomUUID();
    for(const dir of ['','backend','frontend','nested/deployment/config']){
      fs.mkdirSync(path.join(context,dir),{recursive:true});
      for(const name of ['.env','.env.local','.env.production','.env.production.local','.env.test','.env.backup','.env.example.local','.npmrc','private.pem','private.key','.netrc'])fs.writeFileSync(path.join(context,dir,name),sentinel);
    }
    for(const [target,dockerfile] of [['backend','backend/Dockerfile'],['migration','backend/Dockerfile'],['frontend','frontend/Dockerfile']]){
      const tag=id+'-'+target;images.push(tag);
      const args=['build','--no-cache','--network=host','-t',tag,'-f',path.join(context,dockerfile)];
      if(target==='migration')args.push('--target','migration');
      if(target==='frontend')for(const [key,value]of Object.entries(fixture.env).filter(([key])=>key==='BACKEND_INTERNAL_URL'||key.startsWith('NEXT_PUBLIC_')))args.push('--build-arg',`${key}=${value}`);
      docker([...args,context]);
      const user=docker(['image','inspect','--format','{{.Config.User}}',tag],{capture:true}).trim();
      if(!user||['0','root','0:0'].includes(user))throw new Error('Production image must use a non-root user');
      if(target==='backend')docker(['run','--rm','--network','none','--entrypoint','node',tag,'-e',
        "const assert=require('node:assert/strict');assert.equal(process.versions.node.split('.')[0],'24');for(const name of ['prisma','eslint','jsdom'])assert.throws(()=>require.resolve(name));require('@prisma/client');const bcrypt=require('bcrypt');assert.ok(bcrypt.compareSync('synthetic',bcrypt.hashSync('synthetic',4)));"
      ]);
      const archive=path.join(context,target+'.tar');docker(['image','save','-o',archive,tag]);
      // docker save includes image configuration and all uncompressed layer tars.
      // Stream rather than loading potentially gigabyte-sized images into memory.
      const fd=fs.openSync(archive,'r'),buffer=Buffer.alloc(1024*1024);let prior=Buffer.alloc(0),size;
      try{while((size=fs.readSync(fd,buffer,0,buffer.length,null))>0){const chunk=Buffer.concat([prior,buffer.subarray(0,size)]);if(chunk.includes(Buffer.from(sentinel)))throw new Error('Synthetic secret entered an image layer/configuration');prior=Buffer.from(chunk.subarray(-sentinel.length));}}
      finally{fs.closeSync(fd);fs.unlinkSync(archive);}
      console.log(`${target}: non-root image built; sentinel absent from all saved layers/configuration`);
    }
    const runtime=productionConfig();runtime.DATABASE_URL='mysql://root@mysql:3306/release_smoke_test';
    const envArgs=Object.entries(runtime).flatMap(([key,value])=>['-e',`${key}=${value}`]);
    docker(['run','--rm','--network',id,'-e','DATABASE_URL='+runtime.DATABASE_URL,id+'-migration']);
    launch(id+'-backend',['--network',id,'--network-alias','backend',...envArgs,id+'-backend']);
    const probe=(name,url,status=200)=>spawnSync('docker',['exec',name,'node','-e',`fetch(${JSON.stringify(url)}).then(r=>process.exit(r.status===${status}?0:1)).catch(()=>process.exit(1))`],{stdio:'ignore'}).status===0;
    await waitFor(()=>probe(id+'-backend','http://127.0.0.1:8080/health'));
    if(!probe(id+'-backend','http://127.0.0.1:8080/ready')||!probe(id+'-backend','http://127.0.0.1:8080/api/auth/me',401))throw new Error('Backend smoke failed');
    const frontendEnv=Object.entries(fixture.env).flatMap(([key,value])=>['-e',`${key}=${value}`]);
    launch(id+'-frontend',['--network',id,...frontendEnv,id+'-frontend']);
    await waitFor(()=>probe(id+'-frontend','http://127.0.0.1:3000/'));
    for(const kind of ['backend','frontend']){
      const result=spawnSync('docker',['run','--rm','--network','none',id+'-'+kind],{encoding:'utf8',timeout:15000});
      if(result.status!==1||!result.stderr.includes('configuration rejected'))throw new Error('Invalid-config image must exit before listening');
    }
    console.log('Both production images passed startup/HTTP smoke; invalid configuration rejected. Runtime test network has no external egress.');
    if(run('git',['diff','--binary'],{cwd:root,capture:true})!==startingDiff)throw new Error('Verification unexpectedly changed tracked files');
  } finally {
    fixture?.child.kill();
    for(const name of containers.reverse())spawnSync('docker',['rm','-f',name],{stdio:'ignore'});
    for(const tag of images)spawnSync('docker',['image','rm',tag],{stdio:'ignore'});
    if(network)spawnSync('docker',['network','rm',id],{stdio:'ignore'});
    if(context)fs.rmSync(context,{recursive:true,force:true});
    // MySQL owns socket files; remove only our empty socket directories afterward.
    for(const dir of [mysqlDir,redisDir]){try{fs.rmdirSync(dir);}catch{console.error('Remove the disposable socket directory after checking service cleanup: '+dir);}}
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
