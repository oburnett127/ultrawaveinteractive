const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createRequire } = require('node:module');
const { randomBytes, createHash } = require('node:crypto');
const { createClient } = require('redis');
const express = require('express');
const { issueChallenge, redeemChallenge, redemptionInput } = require('../../lib/salesbotChallenge.cjs');
const { authorize } = require('../../lib/salesbotIdentity.cjs');
const { makeCaptureIngress } = require('../../middleware/captureIngress.cjs');
const { makeRateLimit } = require('../../middleware/securityRateLimit.cjs');
const { makeRedisLifecycle } = require('../../lib/redis.cjs');
const verify = require('../../lib/verifyPuzzle.cjs');
const id = 'a'.repeat(64);
const valid = { challengeId: id, solution: '0' };
const storageKey = challenge => 'salesbot:challenge:v1:' + challenge.challengeId;
function solve(seed) { let n = 0; while (!verify(seed, String(n))) n++; return String(n); }
const malformed = [undefined, null, [], true, {}, { ...valid, extra: 1 },
  ...[undefined, null, [], {}, true, 1, '', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), '../'+id, id+' ', 'g'.repeat(64)].map(challengeId => ({ ...valid, challengeId })),
  ...[undefined, null, [], {}, true, 0, -1, 1.5, '', '-1', '1.5', '1e2', '00', '01', '+1', ' 1', '1 ', '1\n', '4294967296', '9'.repeat(100000)].map(solution => ({ ...valid, solution }))];
for (const [i, body] of malformed.entries()) test(`redemption malformed input ${i} rejected before Redis`, async () => {
  let calls = 0;
  await assert.rejects(redeemChallenge({ get() { calls++; } }, body));
  assert.equal(calls, 0);
});
test('canonical solution bounds and strict issuance input', async () => {
  for (const solution of ['0', '1', '4294967295']) assert.deepEqual(redemptionInput({ ...valid, solution }), { ...valid, solution });
  for (const body of [null, [], true, { seed: id }, { difficulty: 0 }, { expiresIn: 999 }, { version: 2 }]) {
    await assert.rejects(issueChallenge({ set() { assert.fail('No write'); } }, body));
  }
});
test('one candidate verification uses exactly one SHA-256 digest, never a server search', async () => {
  const file = require.resolve('../../lib/verifyPuzzle.cjs');
  const module = { exports: {} }; let hashes = 0;
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { module, require: () => ({ createHash(algorithm) { hashes++; assert.equal(algorithm, 'sha256'); return createHash(algorithm); } }) });
  module.exports(id, '0'); assert.equal(hashes, 1);
});
function load(file, deps) {
  const full = path.resolve(__dirname, '../..', file), module = { exports: {} }, local = createRequire(full);
  vm.runInNewContext(fs.readFileSync(full, 'utf8'), { module, require: name => deps[name] || local(name), process });
  return module.exports;
}
const socket = process.env.SECURITY_TEST_REDIS_SOCKET;
if (!socket) test('challenge atomicity requires explicit disposable Redis', { skip: true }, () => {});
else {
  assert.equal(socket, '/tmp/commit3-security/redis.sock');
  const redis = createClient({ socket: { path: socket, reconnectStrategy: false }, disableOfflineQueue: true });
  redis.on('error', () => {});
  test.before(() => redis.connect());
  test.after(() => redis.close());
  async function fixture(t, { issueLimit = 10, redeemLimit = 20, provider = async () => redis, failSession = false } = {}) {
    const conversations = new Map(); let creates = 0;
    const db = { salesConversation: {
      create: async ({ data }) => { creates++; if (failSession) throw Error('synthetic database unavailable'); conversations.set(data.id, { ...data, revision: 0 }); },
      findUnique: async ({ where }) => conversations.get(where.id),
    } };
    const app = express(); app.set('trust proxy', 1);
    app.use(makeCaptureIngress(name => makeRateLimit({ name, limit: name === 'salesbotChallenge' ? issueLimit : redeemLimit, windowSeconds: 60, redisProvider: provider })));
    const deps = { '../lib/redis.cjs': { getRedis: provider }, '../lib/capturePrisma.cjs': db };
    app.use('/api/salesbot/challenge', load('routes/salesbotChallenge.route.cjs', deps));
    app.use('/api/salesbot/init', load('routes/salesbotInit.route.cjs', deps));
    const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    t.after(() => new Promise(r => server.close(r)));
    const ip = '2001:db8:' + randomBytes(12).toString('hex').match(/.{4}/g).join(':');
    const post = async (endpoint, body, headers = {}) => {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/salesbot/${endpoint}`, { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body), signal: AbortSignal.timeout(5000) });
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      return { status: res.status, body: await res.json() };
    };
    return { post, conversations, creates: () => creates };
  }
  test('issuance uses independent random 256-bit ID/seed, compact immutable state and 60-second TTL', async () => {
    const a = await issueChallenge(redis, {}), b = await issueChallenge(redis, {});
    for (const c of [a, b]) {
      assert.match(c.challengeId, /^[a-f0-9]{64}$/); assert.match(c.seed, /^[a-f0-9]{64}$/);
      assert.notEqual(c.seed, c.challengeId); assert.equal(c.version, 1); assert.equal(c.difficulty, 12); assert.equal(c.expiresIn, 60);
      const stored = await redis.get(storageKey(c)); assert.ok(Buffer.byteLength(stored) <= 128);
      assert.deepEqual(JSON.parse(stored), { version: 1, seed: c.seed, difficulty: 12 });
      const ttl = await redis.pTTL(storageKey(c)); assert.ok(ttl > 0 && ttl <= 60000);
    }
    assert.notEqual(a.challengeId, b.challengeId); assert.notEqual(a.seed, b.seed);
    const source = fs.readFileSync(require.resolve('../../lib/salesbotChallenge.cjs'), 'utf8');
    assert.match(source, /randomBytes\(32\)/); assert.doesNotMatch(source, /Math\.random/);
  });
  test('sequential replay and 16 simultaneous HTTP redemptions create exactly one bound identity, with zero AI budget', async t => {
    const h = await fixture(t);
    const before = await redis.keys('ai:cost:*');
    const c = (await h.post('challenge', {})).body;
    const body = { challengeId: c.challengeId, solution: solve(c.seed) };
    const results = await Promise.all(Array.from({ length: 16 }, () => h.post('init', body)));
    assert.equal(results.filter(r => r.status === 200).length, 1);
    assert.equal(results.filter(r => r.status === 400).length, 15);
    assert.equal(h.creates(), 1); assert.equal(h.conversations.size, 1);
    const winner = results.find(r => r.status === 200).body;
    assert.equal((await h.post('init', body)).status, 400); assert.equal(h.creates(), 1);
    assert.equal(await redis.exists(storageKey(c)), 0);
    const request = { cookies: {}, get: name => name === 'X-Salesbot-Token' ? winner.token : winner.sessionId };
    assert.equal(await authorize(redis, request), winner.sessionId);
    assert.notEqual(winner.sessionId, c.challengeId);
    assert.deepEqual(await redis.keys('ai:cost:*'), before);
  });
  test('wrong proofs, substituted metadata, old client-selected protocol and unknown IDs issue no tokens', async t => {
    const h = await fixture(t), a = (await h.post('challenge', {})).body;
    const solution = solve(a.seed);
    // Another random puzzle may coincidentally accept a nonce at this work factor;
    // select a nonmatching candidate to test that the stored seed is actually used.
    let b; do { b = await issueChallenge(redis, {}); } while (verify(b.seed, solution));
    let wrong = 0; while (verify(a.seed, String(wrong))) wrong++;
    for (const body of [{ challengeId: a.challengeId, solution: String(wrong) }, { challengeId: b.challengeId, solution },
      { challengeId: a.challengeId, solution, seed: a.seed }, { challengeId: a.challengeId, solution, difficulty: 0 },
      { challengeId: a.challengeId, solution, version: 2 }, { nonce: solution }, { challengeId: id, solution }]) {
      const result = await h.post('init', body, { 'X-Salesbot-Session': a.seed });
      assert.equal(result.status, 400); assert.equal(result.body.token, undefined);
    }
    assert.equal(h.creates(), 0);
    for (const state of [{ version: 2, seed: a.seed, difficulty: 12 }, { version: 1, seed: a.seed, difficulty: 0 }, null, []]) {
      await redis.set(storageKey(a), JSON.stringify(state), { EX: 60 });
      const result = await h.post('init', { challengeId: a.challengeId, solution }); assert.equal(result.status, 400);
      assert.equal(result.body.error, 'Invalid or expired salesbot challenge.');
    }
  });
  test('expiration is enforced by Redis and fresh challenges recover without reopening expired state', async t => {
    const h = await fixture(t), c = (await h.post('challenge', {})).body;
    const solution = solve(c.seed);
    // Redis applies expiry synchronously with a past TTL; no wall-clock sleep.
    await redis.pExpire(storageKey(c), -1);
    const expired = await h.post('init', { challengeId: c.challengeId, solution });
    assert.equal(expired.status, 400); assert.equal(h.creates(), 0);
    const fresh = (await h.post('challenge', {})).body; assert.notEqual(c.challengeId, fresh.challengeId);
    assert.equal((await h.post('init', { challengeId: fresh.challengeId, solution: solve(fresh.seed) })).status, 200);
  });
  test('exact-value compare prevents consumption of changed challenge state between verification and Lua', async () => {
    const c = await issueChallenge(redis, {}), solution = solve(c.seed);
    const changed = JSON.stringify({ version: 2, seed: c.seed, difficulty: 12 });
    const proxy = { get: (...args) => redis.get(...args), eval: async (...args) => { await redis.set(storageKey(c), changed, { EX: 60 }); return redis.eval(...args); } };
    await assert.rejects(redeemChallenge(proxy, { challengeId: c.challengeId, solution }));
    assert.equal(await redis.get(storageKey(c)), changed);
  });
  test('session creation failure never reopens a consumed challenge or returns a token', async t => {
    const h = await fixture(t, { failSession: true }), c = (await h.post('challenge', {})).body;
    const proof = { challengeId: c.challengeId, solution: solve(c.seed) };
    const failure = await h.post('init', proof); assert.equal(failure.status, 503); assert.equal(failure.body.token, undefined);
    assert.equal((await h.post('init', proof)).status, 400); assert.equal(h.creates(), 1);
    assert.equal(await redis.exists(storageKey(c)), 0);
  });
  test('independent IP buckets bound concurrent issuance and rotating/malformed redemption; spoofed CF header cannot bypass', async t => {
    const h = await fixture(t, { issueLimit: 4, redeemLimit: 3 });
    const before = await redis.keys('ai:cost:*');
    const results = await Promise.all(Array.from({ length: 16 }, (_, n) => h.post('challenge', {}, { 'cf-connecting-ip': `192.0.2.${n+1}` })));
    assert.equal(results.filter(r => r.status === 200).length, 4); assert.equal(results.filter(r => r.status === 429).length, 12);
    assert.equal((await h.post('init', '{')).status, 400);
    assert.equal((await h.post('init', { challengeId: '../arbitrary', solution: '0' })).status, 400);
    assert.equal((await h.post('init', { challengeId: randomBytes(32).toString('hex'), solution: '0' })).status, 400);
    assert.equal((await h.post('init', { challengeId: randomBytes(32).toString('hex'), solution: '0' })).status, 429);
    assert.deepEqual(await redis.keys('ai:cost:*'), before); assert.equal(h.creates(), 0);
  });
  test('malformed issuance is counted and concurrent redemption cannot exceed its own limit', async t => {
    const h = await fixture(t, { issueLimit: 2, redeemLimit: 4 });
    assert.equal((await h.post('challenge', { difficulty: 0 })).status, 400);
    assert.equal((await h.post('challenge', '{')).status, 400);
    assert.equal((await h.post('challenge', {})).status, 429);
    const results = await Promise.all(Array.from({ length: 16 }, () => h.post('init', valid)));
    assert.equal(results.filter(r => r.status === 400).length, 4); assert.equal(results.filter(r => r.status === 429).length, 12);
  });
  for (const failure of ['connect', 'get', 'consume', 'set', 'token', 'limiter']) test(`Redis ${failure} failure denies challenge/session safely`, async t => {
    const c = await issueChallenge(redis, {}), proof = { challengeId: c.challengeId, solution: solve(c.seed) };
    const proxy = new Proxy(redis, { get(target, prop) {
      if ((failure === 'get' && prop === 'get') || (failure === 'set' && prop === 'set') || (failure === 'token' && prop === 'setEx')) return async () => { throw Error('synthetic private store error'); };
      if (prop === 'eval') return (script, options) => { if ((failure === 'consume' && script.includes("'DEL'")) || (failure === 'limiter' && script.includes("'ZADD'"))) throw Error('synthetic private store error'); return target.eval(script, options); };
      const value = target[prop]; return typeof value === 'function' ? value.bind(target) : value;
    } });
    const h = await fixture(t, { provider: async () => { if (failure === 'connect') throw Error('synthetic unavailable'); return proxy; } });
    const result = await h.post(failure === 'set' ? 'challenge' : 'init', failure === 'set' ? {} : proof);
    assert.equal(result.status, 503); assert.equal(result.body.token, undefined); assert.doesNotMatch(JSON.stringify(result.body), /synthetic|stack|salesbot:challenge/);
    if (failure === 'token') { assert.equal(await redis.exists(storageKey(c)), 0); assert.equal((await h.post('init', proof)).status, 400); }
    else assert.equal(h.creates(), 0);
    if (['connect', 'limiter'].includes(failure)) assert.equal((await h.post('challenge', {})).status, 503);
  });
  test('production Redis deadline closes timed-out consume; uncertain consumption stays closed after reconnect', { timeout: 5000 }, async t => {
    const c = await issueChallenge(redis, {}), proof = { challengeId: c.challengeId, solution: solve(c.seed) };
    const stored = await redis.get(storageKey(c));
    let destroyed = 0, consumed;
    const consumption = new Promise(resolve => { consumed = resolve; });
    const lifecycle = makeRedisLifecycle({ timeoutMs: 50, factory: () => ({ isOpen: true, isReady: true, on() {}, async connect() {}, destroy() { this.isOpen = false; destroyed++; },
      get: async () => stored, eval: async (...args) => { await redis.eval(...args); consumed(); return new Promise(() => {}); } }) });
    t.after(() => lifecycle.closeRedis());
    const rejected = assert.rejects(redeemChallenge(await lifecycle.getRedis(), proof));
    await consumption; await rejected; assert.equal(destroyed, 1);
    assert.equal(await redis.exists(storageKey(c)), 0); await assert.rejects(redeemChallenge(redis, proof));
  });
  test('expired-between-read-and-consume state cannot win the atomic transition', async () => {
    const c = await issueChallenge(redis, {}), proof = { challengeId: c.challengeId, solution: solve(c.seed) };
    const proxy = { get: (...args) => redis.get(...args), eval: async (...args) => { await redis.pExpire(storageKey(c), -1); return redis.eval(...args); } };
    await assert.rejects(redeemChallenge(proxy, proof)); assert.equal(await redis.exists(storageKey(c)), 0);
  });
  test('a disconnected real Redis client denies both endpoints without local fallback', async t => {
    const disconnected = createClient({ socket: { path: socket, reconnectStrategy: false }, disableOfflineQueue: true });
    disconnected.on('error', () => {}); await disconnected.connect(); disconnected.destroy();
    const h = await fixture(t, { provider: async () => disconnected });
    for (const endpoint of ['challenge', 'init']) {
      const r = await h.post(endpoint, endpoint === 'challenge' ? {} : valid);
      assert.equal(r.status, 503); assert.equal(r.body.token, undefined);
    }
    assert.equal(h.creates(), 0);
  });
  test('two tabs redeem independent puzzles and retain isolated token/conversation bindings and resume', async t => {
    const h = await fixture(t), identities = [];
    for (let i = 0; i < 2; i++) {
      const c = (await h.post('challenge', {})).body;
      const r = await h.post('init', { challengeId: c.challengeId, solution: solve(c.seed) }); assert.equal(r.status, 200); identities.push(r.body);
    }
    const [a, b] = identities; assert.notEqual(a.token, b.token); assert.notEqual(a.sessionId, b.sessionId); assert.equal(h.conversations.size, 2);
    const mismatch = await h.post('init', {}, { 'X-Salesbot-Session': a.sessionId, 'X-Salesbot-Token': b.token }); assert.equal(mismatch.status, 403);
    const resumed = await h.post('init', {}, { 'X-Salesbot-Session': a.sessionId, 'X-Salesbot-Token': a.token }); assert.equal(resumed.status, 200); assert.equal(resumed.body.sessionId, a.sessionId);
    assert.equal(h.creates(), 2);
  });
}
test('issuance collision never overwrites an existing challenge', async () => {
  let writes = 0;
  await assert.rejects(issueChallenge({ set: async (_key, value, options) => {
    writes++; assert.deepEqual(options, { EX: 60, NX: true }); assert.ok(value.length < 128); return null;
  } }, {}));
  assert.equal(writes, 1);
});
