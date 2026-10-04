const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const secrets = require('../../lib/paymentSecrets.cjs');
const { makePaymentIntegrity } = require('../../lib/paymentIntegrity.cjs');
const validKey = 'a1'.repeat(32);
function runtime(key, tick = async () => {}) {
  const context = { timers: 0, cleared: 0, checks: 0, starts: 0, key, global: {} };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../lib/paymentRuntime.cjs'), 'utf8'), {
    module, global: context.global, process: { env: {} },
    setInterval() { context.timers++; return { unref() {} }; }, clearInterval() { context.cleared++; },
    require(name) {
      if (name === './paymentSecrets.cjs') return { validatePaymentDataKey() { context.checks++; process.env.PAYMENT_DATA_KEY = context.key; return secrets.validatePaymentDataKey(); } };
      if (name === './operations.cjs') return { trackOperation: work => work() };
      if (name === './providerFetch.cjs') return { providerFetch: () => () => { throw new Error('Network forbidden in worker lifecycle tests'); } };
      if (name === 'square') return { SquareClient: class {} };
      if (name === './serviceBillingRuntime.cjs') return { billing: null };
      if (name === './prisma.cjs') return {};
      if (name === './sendReceiptEmail.cjs') return {};
      if (name === './squareWebhookLog.cjs') return { logSquareWebhook() {} };
      if (name === './paymentIntegrity.cjs') return { makePaymentIntegrity: () => ({ tick: stop => { context.starts++; return tick(stop); } }) };
      throw new Error('Unexpected import');
    }
  });
  return { ...module.exports, context };
}
for (const [name, value] of [['missing', ''], ['malformed hex', 'zz'.repeat(32)], ['short decoded key', 'ab'.repeat(31)], ['long decoded key', 'ab'.repeat(33)]]) {
  test(`startup rejects ${name} before constructing worker runtime`, () => {
    assert.throws(() => runtime(value), error => {
      assert.equal(error.code, 'PAYMENT_KEY_CONFIG'); assert.match(error.message, /PAYMENT_DATA_KEY/);
      if (value) assert.ok(!error.stack.includes(value)); return true;
    });
  });
}
test('valid key permits startup; repeated worker start returns one loop and shutdown is permanent', async () => {
  const r = runtime(validKey);
  const first = r.startPaymentWorker(), second = r.startPaymentWorker();
  assert.equal(first, second); assert.equal(r.context.timers, 1); assert.equal(r.context.starts, 1);
  await first(); assert.equal(r.startPaymentWorker(), first); assert.equal(r.context.timers, 1);
});
test('worker cannot start after key configuration becomes invalid', () => {
  const r = runtime(validKey);
  r.context.key = 'invalid';
  assert.throws(() => r.startPaymentWorker(), { code: 'PAYMENT_KEY_CONFIG' });
  assert.equal(r.context.timers, 0); assert.equal(r.context.starts, 0);
});
test('server validates key before app import, worker startup, or HTTP construction', () => {
  const loads = [], messages = [];
  const env = require('../helpers/production-config.cjs')();
  env.PAYMENT_DATA_KEY = 'do-not-echo-secret';
  assert.throws(() => vm.runInNewContext(fs.readFileSync(require.resolve('../../server.cjs'), 'utf8'), {
    __dirname: '/synthetic',
    process: { env, exit(code) { assert.equal(code, 1); throw new Error('startup-stopped'); } },
    console: { error(message) { messages.push(message); } },
    require(name) {
      loads.push(name);
      if (name === 'path') return require('node:path');
      if (name === './lib/startupConfig.cjs') return { validateStartupConfig: () => require('../../lib/startupConfig.cjs').validateStartupConfig(env) };
      throw new Error(`Unexpected dependency ${name}`);
    }
  }), /startup-stopped/);
  assert.deepEqual(loads, ['path', './lib/startupConfig.cjs']);
  assert.match(messages.join(), /PAYMENT_DATA_KEY/);
  assert.ok(!messages.join().includes(env.PAYMENT_DATA_KEY));
});
test('ciphertext envelope errors and authentication errors are classified without leaking data', () => {
  process.env.PAYMENT_DATA_KEY = validKey;
  const encrypted = secrets.seal({ value: 'private-test-value' });
  assert.deepEqual(secrets.unseal(encrypted), { value: 'private-test-value' });
  for (const value of [null, '', encrypted + '.extra', 'AAAA.AAAA.AAAA', encrypted.replace(/^[^.]+/, '***')]) {
    assert.throws(() => secrets.unseal(value), { code: 'PAYMENT_CIPHERTEXT_FORMAT' });
  }
  const parts = encrypted.split('.'); parts[1] = Buffer.alloc(16).toString('base64');
  assert.throws(() => secrets.unseal(parts.join('.')), error => error.code === 'PAYMENT_CIPHERTEXT_AUTH' && !error.stack.includes('private-test-value'));
});
test('shutdown between jobs prevents subsequent worker claims and model scans', async () => {
  let stop = false, scans = 0, claims = 0;
  const service = makePaymentIntegrity({ prisma: { paymentAttempt: {
    async findMany() { scans++; return [{ id: 'one' }, { id: 'two' }]; },
    async updateMany() { claims++; stop = true; return { count: 0 }; },
  } } });
  await service.tick(() => stop);
  assert.equal(scans, 1); assert.equal(claims, 1);
});
test('production server listen callback starts reconciliation before reporting started', () => {
  const env=require('../helpers/production-config.cjs')(), state={}, calls=[];
  const server={listen(port,callback){assert.equal(port,8080);calls.push('listen');callback();},on(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../../server.cjs'),'utf8'),{
    module:{exports:{}},__dirname:'/synthetic',process:{env,on(){}},console,
    require(name){
      const deps={path:require('node:path'),'./lib/startupConfig.cjs':{validateStartupConfig:()=>require('../../lib/startupConfig.cjs').validateStartupConfig(env)},http:{createServer:()=>server},'./app.cjs':{},
        './lib/redis.cjs':{closeRedis(){}},'./lib/logger.cjs':{info(){calls.push('listening');assert.equal(state.started,true);}},'./lib/prisma.cjs':{},
        './lib/operations.cjs':{state,makeShutdown:()=>()=>{},waitForOperations(){}},
        './lib/paymentRuntime.cjs':{startPaymentWorker(){assert.equal(state.started,undefined);calls.push('worker');return async()=>{};}}};
      if(!Object.hasOwn(deps,name))throw Error('Unexpected dependency');return deps[name];
    },
  });
  assert.deepEqual(calls,['listen','worker','listening']);
  assert.match(fs.readFileSync(require.resolve('../../Dockerfile'),'utf8'),/CMD \["node", "backend\/server.cjs"\]/);
});
