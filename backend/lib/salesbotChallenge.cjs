const { randomBytes } = require('node:crypto');
const verifyPuzzle = require('./verifyPuzzle.cjs');
const { CaptureError, keys } = require('./captureInput.cjs');
const VERSION = 1;
const DIFFICULTY = 12; // Preserve the existing 12 leading zero bits.
const TTL_SECONDS = 60;
const opaque = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const key = id => 'salesbot:challenge:v1:' + id;
const invalid = () => new CaptureError('Invalid or expired salesbot challenge.');
const CONSUME = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
 return redis.call('DEL', KEYS[1])
end
return 0`;

function redemptionInput(body) {
  keys(body, ['challengeId', 'solution']);
  if (!opaque(body.challengeId) || typeof body.solution !== 'string' ||
      body.solution.length > 10 || !/^(0|[1-9][0-9]*)$/.test(body.solution) ||
      Number(body.solution) > 4294967295) throw invalid();
  return body;
}

async function issueChallenge(redis, body) {
  keys(body, []);
  const challengeId = randomBytes(32).toString('hex');
  const state = { version: VERSION, seed: randomBytes(32).toString('hex'), difficulty: DIFFICULTY };
  // Never overwrite an existing challenge, even in the improbable collision case.
  if (await redis.set(key(challengeId), JSON.stringify(state), { EX: TTL_SECONDS, NX: true }) !== 'OK') {
    throw new Error('Challenge issuance unavailable');
  }
  return { challengeId, ...state, expiresIn: TTL_SECONDS };
}

async function redeemChallenge(redis, body) {
  const { challengeId, solution } = redemptionInput(body);
  const stored = await redis.get(key(challengeId));
  if (typeof stored !== 'string' || stored.length > 128) throw invalid();
  let state;
  try { state = JSON.parse(stored); } catch { throw invalid(); }
  if (!state || Object.keys(state).length !== 3 || state.version !== VERSION ||
      state.difficulty !== DIFFICULTY || !opaque(state.seed)) throw invalid();
  // Exactly one candidate hash. The server never searches for a solution.
  if (!verifyPuzzle(state.seed, solution)) throw invalid();
  // TTL remains authoritative. Compare the immutable bytes and consume atomically;
  // only the winner may create an identity. Never reopen after downstream failure.
  if (await redis.eval(CONSUME, { keys: [key(challengeId)], arguments: [stored] }) !== 1) throw invalid();
}

module.exports = { issueChallenge, redeemChallenge, redemptionInput, VERSION, DIFFICULTY, TTL_SECONDS };
