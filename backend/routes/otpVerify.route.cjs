const express = require("express");
const router = express.Router();

const rateLimit = require("express-rate-limit");
const prisma = require("../lib/prisma.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const { sanitizeEmail } = require("../lib/sanitizers.cjs");
const { sanitizeNumberString } = require("../lib/sanitizers.cjs");
const { createRedisClient } = require("../lib/redisClient.cjs");
const {
  getOtpSession,
  enforceClientBinding,
  incrementAttempts,
  deleteOtpSession,
  MAX_VERIFY_ATTEMPTS,
} = require("../utils/otpSessions.cjs");

let redis;

const otpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  handler: (req, res) => {
    return res.status(429).json({ error: "Too many OTP requests. Try again later." });
  },
});

async function verifyOtp(email, otp, recaptchaToken) {
  try {
    if (!email || !otp || !recaptchaToken) {
      return res.status(400).json({ error: "Missing email, OTP or Recaptcha token." });
    }

    email = sanitizeEmail(email);
    otp = sanitizeNumberString(otp);

    // 🔐 reCAPTCHA v3 Verification
    const recaptcha = await verifyRecaptchaToken(recaptchaToken, "otp");
    
    //console.log("🔎 recaptcha result:", recaptcha);
    
    if (!recaptcha.success) {
      return res.status(400).json({ error: "Failed reCAPTCHA." });
    }

    // Look up user
    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      return res.status(400).json({ error: "Invalid user." });
    }

    // Check OTP exists
    if (!user.otpCode || !user.otpExpiresAt) {
      return res.status(400).json({ error: "No OTP request found." });
    }

    // Check expiration
    if (user.otpExpiresAt < new Date()) {
      return res.status(400).json({ error: "OTP has expired." });
    }

    // Check match
    if (user.otpCode !== otp.trim()) {
      return res.status(400).json({ error: "Invalid OTP code." });
    }

    // Mark OTP as verified
    await prisma.user.update({
      where: { email },
      data: {
        otpCode: null,
        otpExpiresAt: null,
        otpVerified: true,
      },
    });

    return res.json({ ok: true });
  } catch (err) {
      console.error("OTP VERIFY ERROR:", err);
      return res.status(500).json({ error: "Server error verifying OTP." });
  }
}

router.post("/", otpLimiter, async (req, res) => {
  try {
    redis = createRedisClient();

    const sessionId = req.cookies.otp_session;
    const otp = String(req.body.otp || "").trim();
    const recaptchaToken = String(req.body.recaptchaToken || "").trim();

    if (!sessionId) return res.status(400).json({ error: "OTP session missing." });
    if (!otp) return res.status(400).json({ error: "Missing code." });

    const session = await getOtpSession(redis, sessionId);
    if (!session) return res.status(400).json({ error: "OTP session expired." });

    const okBind = await enforceClientBinding(session, req);
    if (!okBind) return res.status(401).json({ error: "OTP session invalid." });

    const isValid = await verifyOtp(session.email, otp, recaptchaToken);

    if (!isValid) {
      const attempts = await incrementAttempts(redis, sessionId);

      if (attempts >= MAX_VERIFY_ATTEMPTS) {
        await deleteOtpSession(redis, sessionId);
        res.clearCookie("otp_session", { path: "/" });
        return res.status(429).json({ error: "Too many incorrect attempts. Please sign in again." });
      }

      return res.status(401).json({ error: "Invalid code." });
    }

    // ✅ success: cleanup session + cookie
    await deleteOtpSession(redis, sessionId);
    res.clearCookie("otp_session", { path: "/" });

    return res.json({ ok: true });
  } catch (e) {
    console.error("[otp/verify] error:", e);
    return res.status(500).json({ error: "OTP verification failed." });
  }
});

module.exports = router;