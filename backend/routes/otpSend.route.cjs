const express = require("express");
const router = express.Router();
const { getRedis } = require("../lib/redis.cjs");
const { hash, getClientIp, getUserAgent } = require("../utils/security.cjs");
const logger = require("../lib/logger.cjs");
const { sanitizeEmail } = require("../lib/sanitizers.cjs");
const prisma = require("../lib/prisma.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const { getTransporter } = require("../lib/mailerOtp.cjs");
const { hashOtp } = require("../lib/otp.cjs");
const OTP_SESSION_TTL_SECONDS = 10 * 60;
const OTP_CODE_TTL_SECONDS = 5 * 60;
const RESEND_COOLDOWN_SECONDS = 30;
const { sendOtpEmail } = require("../lib/sendOtpEmail.cjs");

function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

router.post("/", async (req, res) => {
  try {

    logger.info("ROUTE:", req.method, req.originalUrl);
    logger.info("RAW COOKIE HEADER:", req.headers.cookie);
    logger.info("PARSED COOKIES:", req.cookies);

    //logger.info("otpSend ROUTE HIT!!!");

    const redis = await getRedis();

    const otpSessionId = req.cookies.otp_session;

    if (!otpSessionId) {
      return res.status(400).json({
        error: "OTP session missing. Please sign in again.",
      });
    }

    const recaptchaToken = req.body.recaptchaToken;

    const nonce = req.body.nonce;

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

    if (!nonce) {
      return res.status(400).json({ error: "Nonce missing." });
    }

    // ----------------------------------------
    // ✅ Validate session
    // ----------------------------------------
    const sessionKey = `otpSession:${otpSessionId}`;
    const sessionRaw = await redis.get(sessionKey);

    if (!sessionRaw) {
      return res.status(400).json({ error: "OTP session expired." });
    }

    const session = JSON.parse(sessionRaw);

    // ----------------------------------------
    // ✅ Validate nonce (correct pattern)
    // ----------------------------------------
    const storedSessionId = await redis.get(`otpNonce:${nonce}`);

    if (!storedSessionId || storedSessionId !== otpSessionId) {
      return res.status(403).json({
        error: "Invalid or expired request token.",
      });
    }

    // 🔥 ONE-TIME USE
    await redis.del(`otpNonce:${nonce}`);

    // ----------------------------------------
    // ✅ Cooldown check
    // ----------------------------------------
    // const now = Date.now();
    // const lastSentAt = session.lastSentAt || 0;
    // const secondsSinceLast = (now - lastSentAt) / 1000;

    // if (lastSentAt && secondsSinceLast < RESEND_COOLDOWN_SECONDS) {
    //   return res.json({
    //     ok: true,
    //     message: "OTP already recently sent.",
    //     cooldownRemaining: Math.ceil(
    //       RESEND_COOLDOWN_SECONDS - secondsSinceLast
    //     ),
    //   });
    // }

    // ----------------------------------------
    // reCAPTCHA
    // ----------------------------------------
    const recaptcha = await verifyRecaptchaToken(recaptchaToken, "otp");

    if (!recaptcha.success) {
      const err = new Error("Failed reCAPTCHA.");
      err.status = 400;
      throw err;
    }

    // ----------------------------------------
    // ✅ Generate OTP (server-side)
    // ----------------------------------------
    const otp = generateOtp();
    const otpHash = await hashOtp(otp);

    // ----------------------------------------
    // ✅ Send email
    // ----------------------------------------
    await sendOtpEmail(session.email, otp);

    // ----------------------------------------
    // ✅ Update session safely (DO NOT overwrite)
    // ----------------------------------------
    session.codeHash = otpHash;
    const now = Date.now();
    session.codeExpiresAt = now + (OTP_CODE_TTL_SECONDS * 1000);
    session.lastSentAt = now;
    session.otpVerified = false;
    session.attempts = 0;

    await redis.set(sessionKey, JSON.stringify(session), {
      EX: OTP_SESSION_TTL_SECONDS,
    });

    logger.info("otpSend route finished successfully");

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