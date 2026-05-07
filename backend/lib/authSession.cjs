//new version
const { getRedis } = require("./redis.cjs");
const { hash, normalizeIp, getClientIp, getUserAgent } = require("../utils/security.cjs");

const AUTH_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

async function saveAuthSession(sessionId, payload) {
  const redis = await getRedis();

  await redis.set(
    `otpSession:${sessionId}`,
    JSON.stringify(payload),
    { EX: AUTH_SESSION_TTL_SECONDS }
  );
}

async function getAuthSession(sessionId, req = null) {
  if (!sessionId) return null;

  const redis = await getRedis();

  // IMPORTANT: use the same key your OTP flow uses
  const raw = await redis.get(`otpSession:${sessionId}`);

  if (!raw) {
    console.log("The session could not be found in redis.");
    return null;
  }

  let session;

  try {
    session = JSON.parse(raw);
  } catch {
    console.log("Session could not be parsed");
    return null;
  }

  // User is not fully authenticated until OTP succeeds
  if (!session.otpVerified) {
    console.log("returning 401, otp was not verified");
    return null;
  }

  // Optional but recommended: enforce IP/UA binding
  if (req) {
    const currentIpHash = hash(normalizeIp(getClientIp(req)));
    const currentUaHash = hash(getUserAgent(req));

    if (session.ipHash !== currentIpHash || session.uaHash !== currentUaHash) {
      console.log("ipHashes not equal or ua hashes not equal");
      return null;
    }
  }

  return {
    userId: session.userId,
    email: session.email,
    isAdmin: Boolean(session.isAdmin),
    verifiedAt: session.verifiedAt,
  };
}

async function deleteAuthSession(sessionId) {
  if (!sessionId) return;

  const redis = await getRedis();
  await redis.del(`otpSession:${sessionId}`);
}

module.exports = {
  saveAuthSession,
  getAuthSession,
  deleteAuthSession,
};