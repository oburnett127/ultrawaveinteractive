const { credentialFingerprint } = require('../lib/credential.cjs');
const { randomUUID } = require('node:crypto');
const { hash, normalizeIp, getClientIp, getUserAgent } = require('./security.cjs');
const { uuid, email, userId, SecurityError } = require('../lib/securityInput.cjs');
const { generateOtp, hashOtp, compareOtp } = require('../lib/otp.cjs');
const OTP_SESSION_TTL_SECONDS = 600;
const RESEND_COOLDOWN_SECONDS = 30;
const MAX_VERIFY_ATTEMPTS = 5;
function fingerprint(req) {
  const ua = getUserAgent(req);
  if (typeof ua !== 'string' || ua.length > 2048) throw new SecurityError('Invalid user agent.');
  return [hash(normalizeIp(getClientIp(req))), hash(ua)];
}
const key = sid => `otpSession:${uuid(sid)}`;
const SCRIPT = `
local time = redis.call('TIME'); local now = tonumber(time[1])*1000 + math.floor(tonumber(time[2])/1000)
local op = ARGV[1]
if op == 'create' then
 local s = cjson.decode(ARGV[4]); s.createdAt = now; s.expiresAt = now + 600000
 return redis.call('SET', KEYS[1], cjson.encode(s), 'PX', 600000, 'NX') and 'OK' or 'INVALID'
end
local raw = redis.call('GET', KEYS[1]); if not raw then return 'INVALID' end
local ok, s = pcall(cjson.decode, raw)
local function int(v) return type(v) == 'number' and v == math.floor(v) end
if not ok or type(s) ~= 'table' or s.version ~= 2 or not int(s.userId) or s.userId <= 0
 or type(s.credential) ~= 'string' or #s.credential ~= 64 or not string.match(s.credential, '^[a-f0-9]+$')
 or type(s.email) ~= 'string' or #s.email > 254 or not string.match(s.email, '^[^%s@]+@[^%s@]+%.[^%s@]+$')
 or type(s.epoch) ~= 'string' or not string.match(s.epoch, '^[a-f0-9%-]+$') or #s.epoch ~= 36
 or not int(s.createdAt) or not int(s.expiresAt) or s.expiresAt - s.createdAt ~= 600000
 or not int(s.attempts) or s.attempts < 0 or s.attempts > 5
 or not int(s.lastSentAt) or s.lastSentAt < 0 or not int(s.codeExpiresAt) or s.codeExpiresAt < 0 or type(s.codeHash) ~= 'string'
 or (s.codeHash ~= '' and (#s.codeHash ~= 60 or not string.match(s.codeHash, '^%$2[aby]%$%d%d%$[./A-Za-z0-9]+$')))
 or type(s.nonce) ~= 'string' or (s.nonce ~= '' and (#s.nonce ~= 36 or not string.match(s.nonce, '^[a-f0-9%-]+$')))
 or not int(s.nonceExpiresAt) or s.nonceExpiresAt < 0
 or s.expiresAt <= now or redis.call('PTTL', KEYS[1]) <= 0 then return 'INVALID' end
if s.ipHash ~= ARGV[2] or s.uaHash ~= ARGV[3] then return 'INVALID' end
if s.attempts >= 5 then return 'LOCKED' end
local function save() redis.call('SET', KEYS[1], cjson.encode(s), 'KEEPTTL') end
if op == 'read' then return cjson.encode(s) end
if op == 'nonce' then
 s.nonce = ARGV[4]; s.nonceExpiresAt = math.min(now + 120000, s.expiresAt); save(); return 'OK'
end
if op == 'send' then
 if s.nonce == '' or s.nonce ~= ARGV[4] or s.nonceExpiresAt <= now then return 'NONCE' end
 s.nonce = ''; s.nonceExpiresAt = 0
 if s.lastSentAt > 0 and now - s.lastSentAt < 30000 then save(); return 'COOLDOWN:' .. math.ceil((30000-now+s.lastSentAt)/1000) end
 s.codeHash = ARGV[5]; s.codeExpiresAt = math.min(now+300000,s.expiresAt); s.lastSentAt = now
 save(); return cjson.encode(s)
end
if op == 'verify' then
 if s.codeHash == '' or s.codeExpiresAt <= now then return 'EXPIRED' end
 if s.codeHash ~= ARGV[4] then return 'CHANGED' end
 if ARGV[5] == '1' then redis.call('DEL', KEYS[1]); return cjson.encode(s) end
 s.attempts = s.attempts + 1; save()
 if s.attempts >= 5 then return 'LOCKED' end
 return 'WRONG'
end
return 'INVALID'`;
function result(value) {
  if (value === 'OK') return value;
  if (value.startsWith('{')) {
    const s = JSON.parse(value);
    userId(s.userId); email(s.email); uuid(s.epoch);
    if (s.codeHash && !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(s.codeHash)) throw new SecurityError('Invalid OTP session.', 401);
    return s;
  }
  if (value.startsWith('COOLDOWN:')) throw new SecurityError('Wait before resending.', 429, Number(value.split(':')[1]));
  if (value === 'LOCKED') throw new SecurityError('Too many invalid attempts. Sign in again.', 429);
  throw new SecurityError('Invalid or expired OTP request. Sign in again or request a new code.', value === 'WRONG' ? 400 : 401);
}
async function transition(redis, sid, req, op, ...args) {
  return result(await redis.eval(SCRIPT, { keys: [key(sid)], arguments: [op, ...fingerprint(req), ...args] }));
}
async function createOtpSession(redis, user, epoch, req) {
  const sid = randomUUID();
  const [ipHash, uaHash] = fingerprint(req);
  const s = { credential: credentialFingerprint(user.passwordHash), version: 2, userId: userId(user.id), email: email(user.email), epoch: uuid(epoch), ipHash, uaHash,
    attempts: 0, lastSentAt: 0, codeHash: '', codeExpiresAt: 0, nonce: '', nonceExpiresAt: 0 };
  await transition(redis, sid, req, 'create', JSON.stringify(s));
  return sid;
}
const getOtpSession = (redis, sid, req) => transition(redis, sid, req, 'read');
async function issueNonce(redis, sid, req) {
  const nonce = randomUUID(); await transition(redis, sid, req, 'nonce', nonce); return nonce;
}
async function prepareSend(redis, sid, nonce, req) {
  uuid(nonce);
  await getOtpSession(redis, sid, req);
  const code = generateOtp(); const codeHash = await hashOtp(code);
  const session = await transition(redis, sid, req, 'send', nonce, codeHash);
  return { session, code };
}
async function consumeOtp(redis, sid, code, req) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new SecurityError('Enter the 6-digit code.');
  const observed = await getOtpSession(redis, sid, req);
  const matches = observed.codeHash ? await compareOtp(code, observed.codeHash) : false;
  return transition(redis, sid, req, 'verify', observed.codeHash, matches ? '1' : '0');
}
module.exports = { createOtpSession, getOtpSession, issueNonce, prepareSend, consumeOtp, OTP_SESSION_TTL_SECONDS, RESEND_COOLDOWN_SECONDS, MAX_VERIFY_ATTEMPTS };
