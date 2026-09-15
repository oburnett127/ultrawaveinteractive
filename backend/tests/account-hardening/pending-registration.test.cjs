const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { createClient } = require('redis');
const { issueRegistration, consumeRegistration, completeRegistration } = require('../../lib/pendingRegistration.cjs');
const { DUMMY_PASSWORD_HASH } = require('../../lib/passwords.cjs');
const key = id => 'registration:v1:' + createHash('sha256').update(id).digest('hex');
const fields = () => ({ email: randomUUID() + '@example.test', name: 'Synthetic', passwordHash: DUMMY_PASSWORD_HASH });
const socket = process.env.SECURITY_TEST_REDIS_SOCKET;
if (!socket) test('pending registration requires disposable Redis', { skip: true }, () => {});
else test('pending registration real Redis authority and failure boundaries', async t => {
  assert.equal(socket, '/tmp/commit3-security/redis.sock');
  const redis = createClient({ socket: { path: socket, reconnectStrategy: false }, disableOfflineQueue: true });
  redis.on('error', () => {}); await redis.connect(); t.after(() => redis.close());
  await t.test('opaque 256-bit identifier, fixed five-minute TTL and bounded hashes-only credential state', async () => {
    const input = fields(), a = await issueRegistration(redis, input), b = await issueRegistration(redis, input);
    assert.match(a.id, /^[a-f0-9]{64}$/); assert.notEqual(a.id, b.id); assert.match(a.code, /^\d{6}$/);
    const raw = await redis.get(key(a.id)), payload = JSON.parse(JSON.parse(raw).payload);
    assert.ok(Buffer.byteLength(raw) < 4096); assert.equal(payload.passwordHash, DUMMY_PASSWORD_HASH);
    assert.equal(payload.code, undefined); assert.equal(payload.password, undefined); assert.equal(payload.id, undefined);
    assert.ok(await redis.ttl(key(a.id)) <= 300); assert.ok(await redis.ttl(key(a.id)) > 290);
    assert.deepEqual(await consumeRegistration(redis, a.id, a.code, input.email), input);
    await assert.rejects(consumeRegistration(redis, a.id, a.code, input.email));
  });
  await t.test('five concurrent wrong codes exhaust proof without lost accounting or TTL extension', async () => {
    const input = fields(), pending = await issueRegistration(redis, input), wrong = pending.code === '111111' ? '222222' : '111111';
    const before = await redis.pTTL(key(pending.id));
    const first = await Promise.allSettled(Array.from({ length: 4 }, () => consumeRegistration(redis, pending.id, wrong, input.email)));
    assert.ok(first.every(r => r.status === 'rejected')); assert.equal(JSON.parse(await redis.get(key(pending.id))).attempts, 4);
    assert.ok(await redis.pTTL(key(pending.id)) <= before);
    await assert.rejects(consumeRegistration(redis, pending.id, wrong, input.email));
    assert.equal(await redis.exists(key(pending.id)), 0);
    await assert.rejects(consumeRegistration(redis, pending.id, pending.code, input.email));
  });
  await t.test('expired proof and expiry between comparison and consumption cannot create users', async () => {
    for (const during of [false, true]) {
      const input = fields(), pending = await issueRegistration(redis, input); let creates = 0;
      if (!during) await redis.pExpire(key(pending.id), -1);
      const proxy = { get: (...args) => redis.get(...args), eval: async (...args) => { await redis.pExpire(key(pending.id), -1); return redis.eval(...args); } };
      await assert.rejects(completeRegistration(proxy, { user: { create: () => { creates++; } } }, pending.id, pending.code, input.email));
      assert.equal(creates, 0);
    }
  });
  await t.test('changed immutable payload between comparison and consumption denies completion', async () => {
    const input = fields(), pending = await issueRegistration(redis, input);
    const proxy = { get: (...args) => redis.get(...args), eval: async (...args) => {
      const changed = JSON.parse(await redis.get(key(pending.id))); changed.payload = JSON.stringify({ ...JSON.parse(changed.payload), email: fields().email });
      await redis.set(key(pending.id), JSON.stringify(changed), { KEEPTTL: true }); return redis.eval(...args);
    } };
    await assert.rejects(consumeRegistration(proxy, pending.id, pending.code, input.email));
    assert.equal(await redis.exists(key(pending.id)), 1);
  });
  await t.test('registration identity/email substitution fails; it is not login OTP authority', async () => {
    const input = fields(), pending = await issueRegistration(redis, input);
    await assert.rejects(consumeRegistration(redis, pending.id, pending.code, fields().email));
    await assert.rejects(consumeRegistration(redis, randomUUID(), pending.code, input.email));
    await assert.rejects(require('../../utils/otpSessions.cjs').getOtpSession(redis, pending.id, {}));
    assert.deepEqual(await consumeRegistration(redis, pending.id, pending.code, input.email), input);
  });
  await t.test('malformed IDs/codes reject before Redis access', async () => {
    for (const [id, code] of [[null, '123456'], ['a'.repeat(64), null], ['a'.repeat(64), {}], ['A'.repeat(64), '123456'], ['a'.repeat(64), '1234567']]) {
      await assert.rejects(consumeRegistration({ get() { assert.fail('No access'); } }, id, code, fields().email));
    }
  });
  await t.test('corrupt state cannot authorize account creation', async () => {
    const input = fields(), pending = await issueRegistration(redis, input), original = JSON.parse(await redis.get(key(pending.id))), payload = JSON.parse(original.payload);
    const values = ['invalid', 'null', JSON.stringify({ ...original, attempts: -1 }), JSON.stringify({ ...original, attempts: 5 }), JSON.stringify({ ...original, payload: JSON.stringify({ ...payload, version: 2 }) }), JSON.stringify({ ...original, payload: JSON.stringify({ ...payload, passwordHash: 'invalid' }) })];
    for (const raw of values) {
      await redis.set(key(pending.id), raw, { EX: 300 });
      await assert.rejects(completeRegistration(redis, { user: { create() { assert.fail('No creation'); } } }, pending.id, pending.code, input.email));
    }
  });
  for (const operation of ['set', 'get', 'eval']) await t.test(`Redis ${operation} failure never creates an account`, async () => {
    const input = fields(), pending = await issueRegistration(redis, input); let creates = 0;
    const proxy = new Proxy(redis, { get(target, property) {
      if (property === operation) return async () => { throw Error('synthetic store unavailable'); };
      return typeof target[property] === 'function' ? target[property].bind(target) : target[property];
    } });
    if (operation === 'set') await assert.rejects(issueRegistration(proxy, input));
    else await assert.rejects(completeRegistration(proxy, { user: { create() { creates++; } } }, pending.id, pending.code, input.email));
    assert.equal(creates, 0);
  });
  await t.test('uncertain consume acknowledgment never restores proof or creates a user', async () => {
    const input = fields(), pending = await issueRegistration(redis, input); let creates = 0;
    const proxy = { get: (...args) => redis.get(...args), eval: async (...args) => { await redis.eval(...args); throw Error('synthetic acknowledgment loss'); } };
    await assert.rejects(completeRegistration(proxy, { user: { create() { creates++; } } }, pending.id, pending.code, input.email));
    assert.equal(creates, 0); assert.equal(await redis.exists(key(pending.id)), 0);
    await assert.rejects(consumeRegistration(redis, pending.id, pending.code, input.email));
  });
});
