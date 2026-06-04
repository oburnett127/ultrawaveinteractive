const express = require("express");
const router = express.Router();

const { getRedis } = require("../lib/redis.cjs");
const { compareOtp } = require("../lib/otp.cjs");
const { hash, normalizeIp, getClientIp, getUserAgent } = require("../utils/security.cjs");
const logger = require("../lib/logger.cjs");
const jwt = require("jsonwebtoken");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");

const OTP_SESSION_TTL_SECONDS = 10 * 60;
const AUTH_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_OTP_ATTEMPTS = 5;

router.post("/", async (req, res) => {
  try {
    // logger.info("ROUTE:", req.method, req.originalUrl);
    // logger.info("RAW COOKIE HEADER:", req.headers.cookie);
    // logger.info("PARSED COOKIES:", req.cookies);

    const recaptchaToken = req.body.recaptchaToken;

    const safeRecaptchaToken = typeof recaptchaToken === "string" ? recaptchaToken.trim() : null;

    if (!safeRecaptchaToken) {
      return res.status(400).json({ ok: false, error: "Missing reCAPTCHA token." });
    }

    const recaptcha = await verifyRecaptchaToken(safeRecaptchaToken, "register");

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

    const session = JSON.parse(raw);

    const currentIpHash = hash(normalizeIp(getClientIp(req)));
    const currentUaHash = hash(getUserAgent(req));

    if (session.ipHash !== currentIpHash || session.uaHash !== currentUaHash) {
      await redis.del(sessionKey);
      return res.status(403).json({
        error: "Security check failed. Please sign in again.",
      });
    }

    // logger.info("VERIFY SESSION DATA:", {
    //   hasCodeHash: Boolean(session.codeHash),
    //   codeExpiresAt: session.codeExpiresAt,
    //   otpVerified: session.otpVerified,
    //   attempts: session.attempts,
    //   lastSentAt: session.lastSentAt,
    // });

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

    const authToken = jwt.sign(
      {
        id: session.userId,
        email: session.email,
        isAdmin: session.isAdmin,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "7d",
      }
    );

    res.cookie("token", authToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    await redis.del(sessionKey);

    res.clearCookie("otp_session");

    logger.info("VERIFY OTP SUCCESS HEADERS:", res.getHeaders());

    return res.json({
      ok: true,
      authenticated: true,
    });

  } catch (err) {
    logger.error("[auth/verify-otp] error:", err);
    return res.status(500).json({
      error: "Failed to verify OTP.",
    });
  }
});

module.exports = router;