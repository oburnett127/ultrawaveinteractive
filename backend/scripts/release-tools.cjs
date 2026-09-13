const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname,'../..');
function run(command,args,{cwd=root,env=process.env,capture=false,timeout=900000}={}) {
  const result=spawnSync(command,args,{cwd,env,encoding:'utf8',stdio:capture?'pipe':'inherit',timeout,maxBuffer:16*1024*1024});
  if(result.error) throw new Error(`${path.basename(command)} verification step could not run (${result.error.code || 'execution error'}). Install the required tool and verify its availability.`);
  if(result.status!==0) throw new Error(`${path.basename(command)} verification step failed (exit ${result.status ?? 'unavailable'}).${capture ? '\n'+(result.stdout || '')+(result.stderr || '') : ''}`);
  return result.stdout;
}
function cleanContext() {
  const destination=fs.mkdtempSync(path.join(os.tmpdir(),'uw-release-context-'));
  try {
    const files=run('git',['ls-files','--cached','--others','--exclude-standard','-z'],{capture:true}).split('\0').filter(Boolean);
    for(const file of files) {
      const source=path.join(root,file);
      if(!fs.existsSync(source)) continue; // reviewed deletions
      if(path.basename(file).startsWith('.env') && path.basename(file)!=='.env.example') throw new Error('A non-example environment file is tracked; release blocked');
      if(fs.lstatSync(source).isSymbolicLink()) throw new Error('Review source symlinks before release context creation');
      fs.mkdirSync(path.dirname(path.join(destination,file)),{recursive:true});
      fs.copyFileSync(source,path.join(destination,file));
    }
    return destination;
  } catch(error) {fs.rmSync(destination,{recursive:true,force:true});throw error;}
}
async function startBlogFixture() {
  const child=spawn(process.execPath,[path.resolve(__dirname,'../tests/helpers/blog-fixture.cjs')],{stdio:['ignore','pipe','inherit']});
  const origin=await new Promise((resolve,reject)=>{
    let text='';const timer=setTimeout(()=>{child.kill();reject(new Error('Build fixture startup timed out'));},10000);
    child.once('error',reject);child.once('exit',()=>{clearTimeout(timer);reject(new Error('Build fixture exited'));});
    child.stdout.on('data',chunk=>{text+=chunk;if(text.includes('\n')){clearTimeout(timer);resolve(JSON.parse(text.split('\n')[0]).origin);}});
  });
  return {child,env:{NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',BACKEND_INTERNAL_URL:origin,NEXT_PUBLIC_SITE_URL:'https://ultrawaveinteractive.com',NEXT_PUBLIC_RECAPTCHA_SITE_KEY:'synthetic',NEXT_PUBLIC_SQUARE_APPLICATION_ID:'synthetic',NEXT_PUBLIC_SQUARE_LOCATION_ID:'synthetic'}};
}
module.exports={run,root,cleanContext,startBlogFixture};
