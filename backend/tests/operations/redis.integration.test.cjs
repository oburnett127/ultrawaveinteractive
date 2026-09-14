const test=require('node:test');
const assert=require('node:assert/strict');
const {createClient}=require('redis');
const {makeRedisLifecycle}=require('../../lib/redis.cjs');
const socket=process.env.SECURITY_TEST_REDIS_SOCKET;
if(!socket)test('Redis lifecycle requires disposable socket',{skip:true},()=>{});
else test('real Redis lifecycle concurrent connect, command timeout destroys actual connection, reconnect and close',async()=>{
  assert.equal(socket,'/tmp/commit3-security/redis.sock');
  let connects=0;const raws=[];
  const life=makeRedisLifecycle({timeoutMs:40,factory:options=>{connects++;const raw=createClient({...options,socket:{path:socket,reconnectStrategy:false}});raws.push(raw);return raw;}});
  try{
    const clients=await Promise.all(Array.from({length:12},()=>life.getRedis()));assert.equal(connects,1);assert.equal(await clients[0].ping(),'PONG');
    await assert.rejects(clients[0].blPop('operations:empty:'+process.pid,0),{code:'DEPENDENCY_TIMEOUT'});assert.equal(raws[0].isOpen,false);
    const next=await life.getRedis();assert.equal(await next.ping(),'PONG');assert.equal(connects,2);
    await Promise.all([life.closeRedis(),life.closeRedis()]);assert.ok(raws.every(c=>!c.isOpen));
  }finally{await life.closeRedis();}
});
