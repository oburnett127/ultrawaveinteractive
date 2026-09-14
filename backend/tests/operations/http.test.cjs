const test = require('node:test');
const assert = require('node:assert/strict');
// Actual app topology, with unavailable stores and no production provider calls.
test('actual liveness survives outage; readiness startup/drain and optional public reads are correctly ordered', async t => {
  Object.assign(process.env, require('../helpers/production-config.cjs')(), { NODE_ENV:'production' });
  const swap = (file, exports) => { const id=require.resolve(file),prior=require.cache[id];require.cache[id]={id,filename:id,loaded:true,exports};t.after(()=>{if(prior)require.cache[id]=prior;else delete require.cache[id];}); };
  let mysqlDown=false;
  swap('../../lib/prisma.cjs',{ $queryRaw:async()=>{if(mysqlDown)throw Error('db down');return 1;},blogPost:{findMany:async()=>[{id:'synthetic',slug:'synthetic'}]} });
  let redisMode = 'offline';
  const policies = [];
  swap('../../lib/redis.cjs',{getRedis:async()=>{
    if (redisMode === 'offline') throw Error('store unavailable');
    return {isReady:true,eval:async(_script,options)=>{
      const policy=options.keys[0].split(':')[2];policies.push(policy);
      return [policy === (redisMode === 'blog_limit' ? 'blogCreate' : 'list') ? 0 : 1,60];
    }};
  }});
  const {state}=require('../../lib/operations.cjs');state.started=false;state.draining=false;
  t.after(()=>{state.started=false;state.draining=false;});
  const app=require('../../app.cjs'),server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
  const base=`http://127.0.0.1:${server.address().port}`;
  const health = await fetch(base+'/health');
  assert.equal(health.status,200);assert.equal(health.headers.get('cache-control'),'no-store');
  assert.equal((await (await fetch(base+'/ready')).json()).status,'starting');state.started=true;
  let response=await fetch(base+'/ready');assert.equal(response.status,503);assert.equal((await response.json()).redis,'unavailable');
  response=await fetch(base+'/api/blog/list');assert.equal(response.status,200);assert.equal((await response.json()).posts[0].id,'synthetic');
  assert.equal((await fetch(base+'/api/auth/me')).status,503);
  mysqlDown=true;assert.equal((await fetch(base+'/health')).status,200);assert.equal((await fetch(base+'/ready')).status,503);
  redisMode='blog_limit';assert.equal((await fetch(base+'/api/blog/list')).status,429);
  assert.equal((await fetch(base+'/api/blog/synthetic')).status,429);
  redisMode='list_limit';assert.equal((await fetch(base+'/api/blog/list')).status,429);
  assert.deepEqual(policies,['blogCreate','blogCreate','blogCreate','list']);
  state.draining=true;assert.equal((await (await fetch(base+'/ready')).json()).status,'draining');assert.equal((await fetch(base+'/api/blog/list')).status,503);
});
