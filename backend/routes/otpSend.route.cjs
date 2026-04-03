const express = require("express");
const router = express.Router();

const { getRedis } = require("../lib/redisClient.cjs");
const { hash, getClientIp, getUserAgent } = require("../utils/security.cjs");

const RESEND_COOLDOWN_SECONDS = 30;
const OTP_TTL_SECONDS = 600;

router.post("/", otpLimiter, async (req, res) => {
  try {
    const otpSessionId = req.cookies.otp_session;

    if (!otpSessionId) {
      return res.status(400).json({
        error: "OTP session missing. Please sign in again.",
      });
    }

    const { recaptchaToken, nonce } = req.body;

    if (!recaptchaToken) {
      return res.status(400).json({ error: "Recaptcha token missing." });
    }

    if (!nonce) {
      return res.status(400).json({ error: "Nonce missing." });
    }

    const redis = await getRedis();

    // ----------------------------------------
    // Validate session
    // ----------------------------------------
    const sessionRaw = await redis.get(`otp_session:${otpSessionId}`);
    if (!sessionRaw) {
      return res.status(400).json({ error: "OTP session expired." });
    }

    const session = JSON.parse(sessionRaw);

    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    const ipHash = hash(ip);
    const uaHash = hash(ua);

    // ----------------------------------------
    // 🛑 IP + UA binding
    // ----------------------------------------
    if (session.ipHash !== ipHash || session.uaHash !== uaHash) {
      return res.status(403).json({
        error: "Session validation failed.",
      });
    }

    // ----------------------------------------
    // 🛑 Nonce validation (ONE-TIME TOKEN)
    // ----------------------------------------
    const storedNonce = await redis.get(`otp_nonce:${otpSessionId}`);

    if (!storedNonce || storedNonce !== nonce) {
      return res.status(403).json({
        error: "Invalid or expired request token.",
      });
    }

    // 🔥 IMPORTANT: delete nonce (one-time use)
    await redis.del(`otp_nonce:${otpSessionId}`);

    // ----------------------------------------
    // Cooldown check
    // ----------------------------------------
    const metaRaw = await redis.get(`otp_meta:${otpSessionId}`);
    const meta = metaRaw ? JSON.parse(metaRaw) : {};

    const now = Date.now();
    const lastSentAt = meta.lastSentAt || 0;
    const secondsSinceLast = (now - lastSentAt) / 1000;

    if (lastSentAt && secondsSinceLast < RESEND_COOLDOWN_SECONDS) {
      return res.json({
        ok: true,
        message: "OTP already recently sent.",
        cooldownRemaining: Math.ceil(
          RESEND_COOLDOWN_SECONDS - secondsSinceLast
        ),
      });
    }

    // ----------------------------------------
    // Send OTP
    // ----------------------------------------
    await sendOtpEmail(session.email, recaptchaToken);

    // ----------------------------------------
    // Update metadata
    // ----------------------------------------
    await redis.set(
      `otp_meta:${otpSessionId}`,
      JSON.stringify({ lastSentAt: now }),
      { EX: OTP_TTL_SECONDS }
    );

    return res.json({
      ok: true,
      message: "OTP sent.",
      cooldownRemaining: RESEND_COOLDOWN_SECONDS,
    });
  } catch (err) {
    logger.error("[otp/send] error:", err);
    return res.status(500).json({ error: "Failed to send OTP." });
  }
});

module.exports = router;