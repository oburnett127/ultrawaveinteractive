const crypto = require("crypto");

const OTP_SESSION_TTL_SECONDS = 10 * 60; // 10 minutes
const RESEND_COOLDOWN_SECONDS = 30;      // 30 seconds between sends
const MAX_VERIFY_ATTEMPTS = 8;           // lock after 8 wrong codes

function getRealIp(req) {
  // Cloudflare -> cf-connecting-ip; proxies -> x-forwarded-for
  return (
    req.headers["cf-connecting-ip"] ||
    (req.headers["x-forwarded-for"] ? String(req.headers["x-forwarded-for"]).split(",")[0].trim() : null) ||
    req.realIp ||
    req.ip ||
    ""
  );
}

function hashUA(req) {
  const ua = String(req.headers["user-agent"] || "");
  return crypto.createHash("sha256").update(ua).digest("hex");
}

function cookieOptions() {
  const ttlSeconds = Number(process.env.OTP_SESSION_TTL_SECONDS || OTP_SESSION_TTL_SECONDS || 600);
  const maxAge = Math.max(60, ttlSeconds) * 1000; // at least 60s, avoid 0/NaN

  const isProd = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
    maxAge,
  };
}

function sessionKey(sessionId) {
  return `otp:sess:${sessionId}`;
}

function resendKey(sessionId) {
  return `otp:resend:${sessionId}`;
}

async function createOtpSession(redis, email, req) {
  const sessionId = crypto.randomUUID();

  const ip = getRealIp(req);
  const uaHash = hashUA(req);

  // Store as a hash (easy to update attempts)
  await redis.hSet(sessionKey(sessionId), {
    email,
    ip,
    uaHash,
    attempts: "0",
    createdAt: String(Date.now()),
  });

  await redis.expire(sessionKey(sessionId), OTP_SESSION_TTL_SECONDS);

  return sessionId;
}

async function getOtpSession(redis, sessionId) {
  if (!sessionId) return null;
  const obj = await redis.hGetAll(sessionKey(sessionId));
  if (!obj || !obj.email) return null;

  return {
    email: obj.email,
    ip: obj.ip || "",
    uaHash: obj.uaHash || "",
    attempts: parseInt(obj.attempts || "0", 10),
    createdAt: parseInt(obj.createdAt || "0", 10),
  };
}

async function deleteOtpSession(redis, sessionId) {
  if (!sessionId) return;
  await redis.del(sessionKey(sessionId));
  await redis.del(resendKey(sessionId));
}

async function enforceClientBinding(session, req) {
  // Recommended: bind OTP session to IP + UA to reduce cookie theft / replay.
  const ip = getRealIp(req);
  const uaHash = hashUA(req);

  if (session.ip && session.ip !== ip) return false;
  if (session.uaHash && session.uaHash !== uaHash) return false;

  return true;
}

async function canResend(redis, sessionId) {
  // Use a cooldown key. If it exists, user must wait.
  const key = resendKey(sessionId);
  const exists = await redis.exists(key);
  if (exists) {
    const ttl = await redis.ttl(key);
    return { ok: false, retryAfterSeconds: Math.max(ttl, 0) };
  }
  return { ok: true, retryAfterSeconds: 0 };
}

async function setResendCooldown(redis, sessionId) {
  await redis.set(resendKey(sessionId), "1", { EX: RESEND_COOLDOWN_SECONDS });
}

async function incrementAttempts(redis, sessionId) {
  // Increment attempts in Redis (atomic)
  const attempts = await redis.hIncrBy(sessionKey(sessionId), "attempts", 1);
  return attempts;
}

async function updateOtpSessionMeta(redis, sessionId, patch) {
  const key = `otp_session:${sessionId}`;
  const raw = await redis.get(key);
  if (!raw) return;

  const session = JSON.parse(raw);
  const updated = { ...session, ...patch };

  await redis.set(key, JSON.stringify(updated), {
    EX: 600, // keep same TTL window you use elsewhere
  });
}



module.exports = {
  OTP_SESSION_TTL_SECONDS,
  RESEND_COOLDOWN_SECONDS,
  MAX_VERIFY_ATTEMPTS,
  cookieOptions,
  createOtpSession,
  getOtpSession,
  deleteOtpSession,
  enforceClientBinding,
  canResend,
  setResendCooldown,
  incrementAttempts,
  updateOtpSessionMeta,
};