const test = require('node:test');
const assert = require('node:assert/strict');
const { makeReadiness, makeShutdown } = require('../../lib/operations.cjs');
const { makeRedisLifecycle } = require('../../lib/redis.cjs');
const { EventEmitter } = require('node:events');
const pending = () => new Promise(() => {});
for (const failure of ['none','mysql','redis','command','timeout','starting','draining']) {
  test(`readiness: ${failure}`, async () => {
    const state = { started: failure !== 'starting', draining: failure === 'draining' };
    const fail = () => { throw new Error('mysql://secret:password@host provider payload'); };
    const check = makeReadiness({ state, timeoutMs: 20,
      mysql: failure === 'mysql' ? fail : failure === 'timeout' ? pending : async () => 1,
      redis: failure === 'redis' ? fail : async () => ({ isOpen: true, ping: failure === 'command' ? fail : async () => 'PONG' }),
    });
    const start = Date.now(), result = await check();
    assert.equal(result.status === 'ready', failure === 'none');
    assert.ok(Date.now() - start < 300); assert.ok(!JSON.stringify(result).includes('secret'));
  });
}
function factory(mode = 'success') {
  let count = 0;
  const raw = new EventEmitter();
  Object.assign(raw, { isOpen: false, isReady: false, destroyed: 0, closed: 0,
    async connect() { count++; raw.isOpen = true; if (mode === 'hang') return pending(); if (mode === 'fail') throw Error('offline'); await new Promise(r => setTimeout(r, 5)); raw.isReady = mode !== 'open'; },
    async ping() { if (mode === 'commandHang') return pending(); return 'PONG'; },
    destroy() { raw.destroyed++; raw.isOpen = raw.isReady = false; },
    async close() { raw.closed++; raw.isOpen = raw.isReady = false; },
  });
  return { raw, count: () => count, factory: () => raw };
}
test('one concurrent ready client, actual active connection closed once, no restart after close', async () => {
  const fake = factory(), life = makeRedisLifecycle({ factory: fake.factory, timeoutMs: 30 });
  const clients = await Promise.all(Array.from({ length: 20 }, () => life.getRedis()));
  assert.equal(fake.count(), 1); assert.ok(clients.every(c => c === clients[0] && c.isReady));
  assert.equal(await clients[0].ping(), 'PONG');
  await Promise.all([life.closeRedis(), life.closeRedis()]); assert.equal(fake.raw.closed, 1);
  await assert.rejects(life.getRedis());
});
for (const mode of ['fail','hang','open','commandHang']) test(`Redis bounded failure: ${mode}`, async () => {
  const fake = factory(mode), life = makeRedisLifecycle({ factory: fake.factory, timeoutMs: 20 });
  if (mode === 'commandHang') { const c = await life.getRedis(); await assert.rejects(c.ping(), { code: 'DEPENDENCY_TIMEOUT' }); }
  else await assert.rejects(life.getRedis());
  await life.closeRedis(); assert.ok(fake.raw.destroyed > 0);
});
test('SIGTERM-equivalent drains before all teardown; repeated shutdown shares completion', async () => {
  const events = [], state = { started: true, draining: false };
  const record = name => { assert.equal(state.draining, true); events.push(name); };
  const shutdown = makeShutdown({ state, server: { close(done) { record('http'); done(); }, closeAllConnections() {} },
    stopWorker: async () => record('worker'), disconnect: async () => record('mysql'), closeRedis: async () => record('redis'), finish: code => events.push(code) });
  const first = shutdown(); assert.equal(state.draining, true); assert.equal(shutdown(), first); await first;
  assert.ok(events.indexOf('mysql') > events.indexOf('worker')); assert.deepEqual(events.slice(-3), ['mysql','redis',0]);
  global.__SHUTTING_DOWN__ = false;
});
test('hung worker forces finite completion without disconnecting its stores', async () => {
  const events = [];
  const shutdown = makeShutdown({ state: {}, server: { close() {}, closeAllConnections() { events.push('forcedHTTP'); } }, stopWorker: pending,
    disconnect: () => events.push('mysql'), closeRedis: () => events.push('redis'), finish: code => events.push(code), graceMs: 40, httpMs: 10 });
  await shutdown(); assert.deepEqual(events, ['forcedHTTP',1]); global.__SHUTTING_DOWN__ = false;
});
test('fatal errors during an existing drain retain a nonzero exit status', async () => {
  let release;
  const worker = new Promise(resolve => { release = resolve; });
  const shutdown = makeShutdown({ state: {}, server: {close(done) {done();}},
    stopWorker: () => worker, disconnect: async () => {}, closeRedis: async () => {}, finish: code => assert.equal(code, 1) });
  const first = shutdown();
  assert.equal(shutdown(true), first);
  release();
  await first;
  global.__SHUTTING_DOWN__ = false;
});
test('shutdown bounds hung store cleanup and still invokes remaining cleanup', async () => {
  const events=[];
  const shutdown=makeShutdown({state:{},server:{close(done){done();},closeAllConnections(){}},stopWorker:async()=>{},disconnect:pending,closeRedis:async()=>events.push('redis'),finish:code=>events.push(code),graceMs:2500});
  await shutdown();assert.deepEqual(events,['redis',1]);global.__SHUTTING_DOWN__=false;
});
test('readiness changes to draining even if healthy probes complete after drain begins',async()=>{
  const state={started:true,draining:false};let resolve;
  const mysql=new Promise(r=>resolve=r);const check=makeReadiness({state,mysql:()=>mysql,redis:async()=>({ping:async()=> 'PONG'})});
  const result=check();state.draining=true;resolve();assert.equal((await result).status,'draining');
});
test('late connection success after timeout cannot leave an orphan client',async()=>{
  const fake=factory();fake.raw.connect=async()=>{await new Promise(r=>setTimeout(r,30));fake.raw.isOpen=fake.raw.isReady=true;};
  const life=makeRedisLifecycle({factory:fake.factory,timeoutMs:10});await assert.rejects(life.getRedis());
  await new Promise(r=>setTimeout(r,40));assert.equal(fake.raw.isOpen,false);await life.closeRedis();
});
test('real HTTP shutdown drains an in-flight response before store teardown',async()=>{
  const http=require('node:http');let completed=false,started;
  const entered=new Promise(r=>started=r);
  const server=http.createServer((req,res)=>{started();setTimeout(()=>{completed=true;res.end('finished');},25);});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const request=fetch(`http://127.0.0.1:${server.address().port}`);await entered;
  const shutdown=makeShutdown({state:{},server,stopWorker:async()=>{},disconnect:async()=>assert.equal(completed,true),closeRedis:async()=>{},finish:code=>assert.equal(code,0),httpMs:200});
  await shutdown();assert.equal(await (await request).text(),'finished');assert.equal(server.listening,false);global.__SHUTTING_DOWN__=false;
});
test('client disconnect does not release in-flight payment work before persistence',async()=>{
  const {state,trackOperation,waitForOperations}=require('../../lib/operations.cjs');state.draining=false;
  let finishPayment;const payment=trackOperation(()=>new Promise(r=>finishPayment=r));await Promise.resolve();
  let disconnected=false;
  const shutdown=makeShutdown({state,server:{close(done){done();},closeAllConnections(){}},stopWorker:async()=>{},waitOperations:waitForOperations,
    disconnect:async()=>{disconnected=true;},closeRedis:async()=>{},finish:code=>assert.equal(code,0)});
  const closing=shutdown();await assert.rejects(trackOperation(()=>{throw Error('Must never initiate new work');}),/draining/);
  await new Promise(r=>setTimeout(r,10));assert.equal(disconnected,false);finishPayment();await payment;await closing;assert.equal(disconnected,true);
  state.draining=false;global.__SHUTTING_DOWN__=false;
});
