const express = require("express");
const router = express.Router();
const { getRedis } = require("../lib/redis.cjs");
const { hash, getClientIp, getUserAgent } = require("../utils/security.cjs");
const logger = require("../lib/logger.cjs");
const { sanitizeEmail } = require("../lib/sanitizers.cjs");
const prisma = require("../lib/prisma.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const { getTransporter } = require("../lib/mailerOtp.cjs");
const RESEND_COOLDOWN_SECONDS = 30;
const OTP_TTL_SECONDS = 600;

function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function sendOtpEmail(email, recaptchaToken) {
  try {
    if (!email) {
      const err = new Error("Email is required.");
      err.status = 400;
      throw err;
    }

    email = sanitizeEmail(email);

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
    // Find user
    // ----------------------------------------
    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      const err = new Error("No user found with that email.");
      err.status = 404;
      throw err;
    }

    // ----------------------------------------
    // Generate OTP
    // ----------------------------------------
    const otp = generateOtp();

    await prisma.user.update({
      where: { email },
      data: {
        otpCode: otp,
        otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
        otpVerified: false,
      },
    });

    // ----------------------------------------
    // Send email
    // ----------------------------------------
    const transporter = await getTransporter();

    await transporter.sendMail({
      to: email,
      from: process.env.EMAIL_FROM,
      subject: "Your Ultrawave Interactive OTP Code",
      text: `Your OTP code is: ${otp}\n\nIt expires in 5 minutes.`,
    });

    return { ok: true };

  } catch (err) {
    console.error("OTP SEND ERROR:", err);

    // Preserve status if already set
    if (!err.status) {
      err.status = 500;
      err.message = "Server error sending OTP.";
    }

    throw err;
  }
}

router.post("/", async (req, res) => {
  try {

    const redis = await getRedis();

    console.log("🍪 cookies:", req.cookies);
    console.log("🔑 sessionId:", req.cookies.otp_session);

    const key = `otpSession:${req.cookies.otp_session}`;
    console.log("🧠 redis key:", key);

    const raw = await redis.get(key);
    console.log("📦 redis value:", raw);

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
      `otpSession:${otpSessionId}`,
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