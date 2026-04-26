//new version
const { getRedis } = require("./redis.cjs");

const AUTH_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

async function saveAuthSession(sessionId, payload) {
  const redis = await getRedis();

  await redis.set(
    `otpSession:${sessionId}`,
    JSON.stringify(payload),
    { EX: AUTH_SESSION_TTL_SECONDS }
  );
}

async function getAuthSession(sessionId) {
  if (!sessionId) return null;

  const redis = await getRedis();
  const raw = await redis.get(`sess:${sessionId}`);
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function deleteAuthSession(sessionId) {
  if (!sessionId) return;

  const redis = await getRedis();
  await redis.del(`sess:${sessionId}`);
}

module.exports = {
  saveAuthSession,
  getAuthSession,
  deleteAuthSession,
};