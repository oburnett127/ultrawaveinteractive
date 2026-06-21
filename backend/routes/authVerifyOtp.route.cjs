const express = require("express");
const router = express.Router();

const { getRedis } = require("../lib/redis.cjs");
const { compareOtp } = require("../lib/otp.cjs");
const { hash, normalizeIp, getClientIp, getUserAgent } = require("../utils/security.cjs");
const logger = require("../lib/logger.cjs");
const jwt = require("jsonwebtoken");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const OTP_SESSION_TTL_SECONDS = 10 * 60;
const AUTH_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_OTP_ATTEMPTS = 5;

router.post("/", asyncHandler(async (req, res) => {
  const recaptchaToken = req.body.recaptchaToken;

  const safeRecaptchaToken = typeof recaptchaToken === "string" ? recaptchaToken.trim() : null;

  if (!safeRecaptchaToken) {
    return res.status(400).json({ ok: false, error: "Missing reCAPTCHA token." });
  }

  const recaptcha = await verifyRecaptchaToken(safeRecaptchaToken, "otp");

  if (!recaptcha.success) {
    return res.status(400).json({
      ok: false,
      error: `Failed reCAPTCHA verification: ${recaptcha.error || "unknown"}`,
    });
  }

  const redis = await getRedis();
  const sessionId = req.cookies.otp_session;

  if (!sessionId) {
    return res.status(401).json({ error: "OTP session missing." });
  }

  const code = String(req.body.code || "").trim();

  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "Enter the 6-digit code." });
  }

  const sessionKey = `otpSession:${sessionId}`;
  const raw = await redis.get(sessionKey);

  if (!raw) {
    return res.status(401).json({ error: "OTP session expired." });
  }

  let session;

  try {
    session = JSON.parse(raw);
  } catch {
    await redis.del(sessionKey);

    return res.status(401).json({
      error: "Invalid session.",
    });
  }

  const currentIpHash = hash(normalizeIp(getClientIp(req)));
  const currentUaHash = hash(getUserAgent(req));

  if (session.ipHash !== currentIpHash || session.uaHash !== currentUaHash) {
    await redis.del(sessionKey);
    logger.warn("OTP session fingerprint mismatch", {
      userId: session.userId,
    });
    return res.status(403).json({
      error: "Security check failed. Please sign in again.",
    });
  }

  if (!session.codeHash || !session.codeExpiresAt) {
    return res.status(400).json({
      error: "No OTP code is active. Please request a new code.",
    });
  }

  if (Date.now() > session.codeExpiresAt) {
    session.codeHash = null;
    session.codeExpiresAt = null;

    await redis.set(sessionKey, JSON.stringify(session), {
      EX: OTP_SESSION_TTL_SECONDS,
    });

    return res.status(400).json({
      error: "OTP expired. Please request a new code.",
    });
  }

  session.attempts = Number(session.attempts || 0) + 1;

  if (session.attempts > MAX_OTP_ATTEMPTS) {
    await redis.del(sessionKey);

    return res.status(429).json({
      error: "Too many invalid attempts. Please sign in again.",
    });
  }

  const valid = await compareOtp(code, session.codeHash);

  if (!valid) {
    await redis.set(sessionKey, JSON.stringify(session), {
      EX: OTP_SESSION_TTL_SECONDS,
    });

    return res.status(400).json({
      error: "Invalid OTP code.",
    });
  }

  if (!process.env.JWT_SECRET) {
    logger.error("JWT_SECRET missing");
    throw new Error("Server configuration error");
  }

  if (
    !Number.isInteger(session.userId) ||
    typeof session.email !== "string"
  ) {
    await redis.del(sessionKey);

    return res.status(401).json({
      error: "Invalid session.",
    });
  }

  const authToken = jwt.sign(
    {
      id: session.userId,
      email: session.email,
      isAdmin: session.isAdmin,
    },
    process.env.JWT_SECRET,
    {
      expiresIn: AUTH_SESSION_TTL_SECONDS,
    }
  );

  res.cookie("token", authToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "none",
    maxAge: AUTH_SESSION_TTL_SECONDS * 1000,
    path: "/",
  });

  logger.info("OTP verified successfully", {
    userId: session.userId,
  });

  await redis.del(sessionKey);

  res.clearCookie("otp_session", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "none",
  });

  return res.json({
    ok: true,
    authenticated: true,
  });
}));

module.exports = router;