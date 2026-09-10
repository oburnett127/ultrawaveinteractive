const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { validFingerprint } = require('./credential.cjs');
const { getRedis } = require('./redis.cjs');
const { uuid, userId, SecurityError } = require('./securityInput.cjs');
const AUTH_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const EPOCH_TTL = AUTH_SESSION_TTL_SECONDS + 600;
const epochKey = id => `auth:epoch:${userId(id)}`;
const sessionKey = sid => `auth:session:${uuid(sid)}`;
const EPOCH = `
local v = redis.call('GET', KEYS[1])
if not v then v = ARGV[1] end
redis.call('SET', KEYS[1], v, 'EX', ARGV[2])
return v`;
const CREATE = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
if redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3], 'NX') then
 redis.call('EXPIRE', KEYS[1], ARGV[4]); return 1
end
return 0`;
const READ = `
local raw = redis.call('GET', KEYS[1])
if not raw or redis.call('PTTL', KEYS[1]) <= 0 then return '' end
local ok, s = pcall(cjson.decode, raw)
if not ok or type(s) ~= 'table' or s.userId ~= tonumber(ARGV[1]) or type(s.epoch) ~= 'string' then return '' end
if redis.call('GET', KEYS[2]) ~= s.epoch then return '' end
return raw`;
async function getUserEpoch(id, redis = null) {
  redis ||= await getRedis();
  return uuid(await redis.eval(EPOCH, { keys: [epochKey(id)], arguments: [randomUUID(), String(EPOCH_TTL)] }));
}
async function saveAuthSession(id, epoch, redis = null, credential) {
  if (!validFingerprint(credential)) throw new SecurityError('Sign in again.', 401);
  userId(id); uuid(epoch); redis ||= await getRedis();
  if (!process.env.JWT_SECRET) throw new Error('Authentication configuration unavailable');
  const sid = randomUUID();
  const token = jwt.sign({ sid }, process.env.JWT_SECRET, { subject: String(id), algorithm: 'HS256', expiresIn: AUTH_SESSION_TTL_SECONDS });
  const stored = await redis.eval(CREATE, { keys: [epochKey(id), sessionKey(sid)],
    arguments: [epoch, JSON.stringify({ userId: id, epoch, credential }), String(AUTH_SESSION_TTL_SECONDS), String(EPOCH_TTL)] });
  if (stored !== 1) throw new SecurityError('Authentication ceremony revoked. Sign in again.', 401);
  return token;
}
function decodeToken(token) {
  try {
    if (typeof token !== 'string' || token.length > 4096) return null;
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (typeof decoded.sub !== 'string' || !/^[1-9]\d*$/.test(decoded.sub) || !Number.isInteger(decoded.exp)) return null;
    return { userId: userId(Number(decoded.sub)), sid: uuid(decoded.sid) };
  } catch { return null; }
}
async function getAuthSession(token, redis = null) {
  const decoded = decodeToken(token);
  if (!decoded) return null;
  redis ||= await getRedis();
  const raw = await redis.eval(READ, { keys: [sessionKey(decoded.sid), epochKey(decoded.userId)], arguments: [String(decoded.userId)] });
  if (!raw) return null;
  const stored = JSON.parse(raw);
  return validFingerprint(stored.credential) ? { ...decoded, credential: stored.credential } : null;
}
async function deleteAuthSession(token, redis = null) {
  const decoded = decodeToken(token);
  if (!decoded) return;
  redis ||= await getRedis();
  await redis.del(sessionKey(decoded.sid));
}
// No unbounded session index: changing one random epoch invalidates all sessions
// and pre-auth ceremonies issued under the previous epoch. Missing epochs deny.
async function revokeUserSessions(id, redis = null) {
  redis ||= await getRedis();
  await redis.set(epochKey(id), randomUUID(), { EX: EPOCH_TTL });
}
module.exports = { AUTH_SESSION_TTL_SECONDS, getUserEpoch, saveAuthSession, getAuthSession, deleteAuthSession, revokeUserSessions };
