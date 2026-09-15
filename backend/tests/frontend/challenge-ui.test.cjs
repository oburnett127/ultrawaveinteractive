const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { makeSalesChatClient } = require('../../../frontend/lib/salesChatClient.cjs');
const { solvePuzzle } = require('../../../frontend/lib/solvePuzzle.js');
const verify = require('../../lib/verifyPuzzle.cjs');
const challenge = n => ({ ok: true, challengeId: String(n).repeat(64), seed: 'b'.repeat(64), version: 1, difficulty: 12, expiresIn: 60 });
const response = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
const storage = () => ({ getItem: () => null, setItem() {} });
test('expired/replayed redemption waits for user retry, which requests and solves a fresh challenge', async () => {
  const calls = [], solved = []; let issued = 0;
  const client = makeSalesChatClient({ storage: storage(), solvePuzzle: async c => { solved.push(c); return '123'; }, fetchImpl: async (url, options) => {
    calls.push({ url, options }); assert.ok(options.signal instanceof AbortSignal); assert.equal(options.cache, 'no-store');
    if (url.endsWith('/challenge')) return response(challenge(++issued));
    return issued === 1 ? response({ ok: false, error: 'Invalid or expired salesbot challenge.' }, 400) : response({ ok: true, sessionId: 'server-identity', token: 'server-token', revision: 0 });
  } });
  await assert.rejects(client.initialize(), /fresh challenge/); assert.equal(calls.length, 2);
  const initialized = await client.initialize(); assert.equal(initialized.sessionId, 'server-identity'); assert.equal(calls.length, 4);
  assert.notEqual(solved[0].challengeId, solved[1].challengeId);
  assert.deepEqual(JSON.parse(calls[3].options.body), { challengeId: challenge(2).challengeId, solution: '123' });
  assert.equal(calls[3].options.headers['X-Salesbot-Session'], undefined);
  client.close();
});
for (const phase of ['challenge', 'redemption']) test(`disposal aborts pending ${phase} fetch and prevents further work`, async () => {
  let started; const began = new Promise(r => { started = r; }); let signal, calls = 0;
  const client = makeSalesChatClient({ storage: storage(), solvePuzzle: async () => '0', fetchImpl: async (url, options) => {
    calls++;
    if (phase === 'redemption' && url.endsWith('/challenge')) return response(challenge(1));
    signal = options.signal; started();
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  } });
  const pending = client.initialize(); await began; client.close(); await assert.rejects(pending);
  assert.equal(signal.aborted, true); assert.equal(calls, phase === 'challenge' ? 1 : 2);
});
test('caller cancellation aborts initialization before chat submission', async () => {
  const controller = new AbortController(); let started; const began = new Promise(r => { started = r; });
  const client = makeSalesChatClient({ storage: storage(), fetchImpl: async (_url, options) => {
    started(); return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
  } });
  const pending = client.send('hi', controller.signal); await began; controller.abort(); await assert.rejects(pending); client.close();
});
test('challenge and redemption both receive the existing 15-second network deadline', async () => {
  const original = AbortSignal.timeout, durations = [];
  AbortSignal.timeout = ms => { durations.push(ms); return original(1000); };
  try {
    const client = makeSalesChatClient({ storage: storage(), solvePuzzle: async () => '0', fetchImpl: async url => response(url.endsWith('/challenge') ? challenge(1) : { ok: true, token: 'token', sessionId: 'identity' }) });
    await client.initialize(); client.close(); assert.deepEqual(durations, [15000, 15000]);
  } finally { AbortSignal.timeout = original; }
});
test('unsupported or tampered worker protocol rejects before worker construction', async () => {
  for (const c of [null, {}, { ...challenge(1), version: 2 }, { ...challenge(1), difficulty: 0 }, { ...challenge(1), seed: [] }, { ...challenge(1), challengeId: 'short' }]) {
    await assert.rejects(solvePuzzle(c, { WorkerImpl: class { constructor() { assert.fail('No worker'); } } }), /Chat initialization/);
  }
});
test('worker postMessage failure and pre-aborted initialization cleanly reject', async () => {
  let terminations = 0;
  class BrokenWorker { postMessage() { throw Error('synthetic'); } terminate() { terminations++; } }
  await assert.rejects(solvePuzzle(challenge(1), { WorkerImpl: BrokenWorker })); assert.equal(terminations, 1);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(solvePuzzle(challenge(1), { signal: controller.signal, WorkerImpl: BrokenWorker })); assert.equal(terminations, 1);
});
test('actual versioned worker solves the server puzzle with the unchanged SHA-256 rule', async () => {
  let solution;
  const self = { postMessage: result => { solution = result; } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../../frontend/public/puzzleWorker.js'), 'utf8'), { self, crypto: webcrypto, TextEncoder, Uint8Array });
  await self.onmessage({ data: challenge(1) });
  assert.match(solution, /^(0|[1-9][0-9]*)$/); assert.ok(verify(challenge(1).seed, solution));
  await assert.rejects(self.onmessage({ data: { ...challenge(1), difficulty: 0 } }), /Invalid puzzle protocol/);
});
