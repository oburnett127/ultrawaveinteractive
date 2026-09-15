const { randomBytes, createHash } = require('node:crypto');
const { generateOtp, hashOtp, compareOtp } = require('./otp.cjs');
const { email, SecurityError } = require('./securityInput.cjs');
const { PASSWORD_ROUNDS } = require('./passwords.cjs');
const TTL_SECONDS = 300;
const invalid = () => new SecurityError('Invalid or expired registration code. Retry or start a new registration request.');
function key(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw invalid();
  return 'registration:v1:' + createHash('sha256').update(id).digest('hex');
}
const CONSUME = `
local raw = redis.call('GET', KEYS[1]); if not raw then return 0 end
local ok, s = pcall(cjson.decode, raw)
if not ok or type(s) ~= 'table' or s.payload ~= ARGV[1]
 or type(s.attempts) ~= 'number' or s.attempts < 0 or s.attempts ~= math.floor(s.attempts)
 or s.attempts >= 5 then return 0 end
if ARGV[2] == '1' then redis.call('DEL', KEYS[1]); return 1 end
s.attempts = s.attempts + 1
if s.attempts >= 5 then redis.call('DEL', KEYS[1])
else redis.call('SET', KEYS[1], cjson.encode(s), 'KEEPTTL') end
return 0`;

async function issueRegistration(redis, fields) {
  const id = randomBytes(32).toString('hex'), code = generateOtp();
  const payload = JSON.stringify({ version: 1, ...fields, codeHash: await hashOtp(code) });
  if (Buffer.byteLength(payload) > 2048) throw invalid();
  if (await redis.set(key(id), JSON.stringify({ payload, attempts: 0 }), { NX: true, EX: TTL_SECONDS }) !== 'OK') {
    throw new Error('Registration unavailable');
  }
  return { id, code };
}

async function consumeRegistration(redis, id, code, address) {
  const storeKey = key(id);
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw invalid();
  const normalized = email(address);
  const raw = await redis.get(storeKey);
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > 4096) throw invalid();
  let state, fields;
  try { state = JSON.parse(raw); fields = JSON.parse(state.payload); } catch { throw invalid(); }
  if (!state || !Number.isInteger(state.attempts) || state.attempts < 0 || state.attempts >= 5 ||
      !fields || fields.version !== 1 || fields.email !== normalized ||
      !(fields.name === null || (typeof fields.name === 'string' && fields.name.length <= 200)) ||
      typeof fields.passwordHash !== 'string' || !new RegExp('^\\$2[aby]\\$' + PASSWORD_ROUNDS + '\\$[./A-Za-z0-9]{53}$').test(fields.passwordHash) ||
      typeof fields.codeHash !== 'string' || !/^\$2[aby]\$10\$[./A-Za-z0-9]{53}$/.test(fields.codeHash)) throw invalid();
  const matches = await compareOtp(code, fields.codeHash);
  // Compare immutable payload, then count guesses/consume under one Redis Lua
  // boundary. Concurrent wrong guesses each count; only one proof can win.
  if (await redis.eval(CONSUME, { keys: [storeKey], arguments: [state.payload, matches ? '1' : '0'] }) !== 1) throw invalid();
  return { email: fields.email, name: fields.name, passwordHash: fields.passwordHash };
}

async function completeRegistration(redis, prisma, id, code, address) {
  const fields = await consumeRegistration(redis, id, code, address);
  // Consumption stays final even if MySQL fails. Independent proofs for the same
  // email still meet the existing unique constraint. Never update an existing row.
  try { await prisma.user.create({ data: { ...fields, isAdmin: false, isActive: true }, select: { id: true } }); }
  catch (error) { if (error.code !== 'P2002') throw error; }
}
module.exports = { issueRegistration, consumeRegistration, completeRegistration, TTL_SECONDS };
