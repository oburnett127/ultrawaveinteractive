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

function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function sendOtpEmail(email, recaptchaToken, otp) {
  try {
    console.log("sendOtpEmail called");

    if (!email) {
      const err = new Error("Email is required.");
      err.status = 400;
      throw err;
    }

    email = sanitizeEmail(email);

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

    console.log("sendOtpEmail successful");

  } catch (err) {
    console.log("sendOtpEmail error occurred");
    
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

    console.log("ROUTE:", req.method, req.originalUrl);
    console.log("RAW COOKIE HEADER:", req.headers.cookie);
    console.log("PARSED COOKIES:", req.cookies);

    console.log("otpSend ROUTE HIT!!!");

    const redis = await getRedis();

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

//console.log("recaptchaTokenOnBackend=",recaptchaToken);

console.log("otpSend route line 1");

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

    console.log("otpSend route line 2");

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

console.log("otpSend route line 3");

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
    await sendOtpEmail(session.email, recaptchaToken, otp);

    // ----------------------------------------
    // ✅ Update session safely (DO NOT overwrite)
    // ----------------------------------------
    session.codeHash = otpHash;
    const now = Date.now();
    session.codeExpiresAt = now + (OTP_CODE_TTL_SECONDS * 1000);
    session.lastSentAt = now;
    session.otpVerified = false;
    session.attempts = 0;

console.log("otpSend route line 4");

    await redis.set(sessionKey, JSON.stringify(session), {
      EX: OTP_SESSION_TTL_SECONDS,
    });

    console.log("otpSend route finished successfully");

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