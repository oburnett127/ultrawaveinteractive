const express = require("express");
const router = express.Router();
const rateLimit = require("express-rate-limit");
const prisma = require("../lib/prisma.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const { sanitizeEmail, sanitizeNumberString } = require("../lib/sanitizers.cjs");
const {
  getOtpSession,
  enforceClientBinding,
  incrementAttempts,
  deleteOtpSession,
  MAX_VERIFY_ATTEMPTS,
} = require("../utils/otpSessions.cjs");
const { getRedis } = require("../lib/redis.cjs");
const logger = require("../lib/logger.cjs");

/* --------------------------------------------------
   OTP verification helper
   ✅ RETURNS BOOLEAN ONLY
   ❌ DOES NOT TOUCH res
-------------------------------------------------- */
/* --------------------------------------------------
   POST /api/otp/verify
-------------------------------------------------- */
async function verifyOtp(email, otp, recaptchaToken) {
  try {
    if (!email || !otp || !recaptchaToken) {
      return false;
    }

    email = sanitizeEmail(email);
    otp = sanitizeNumberString(otp);

    // 🔐 reCAPTCHA v3 verification
    const recaptcha = await verifyRecaptchaToken(recaptchaToken, "otp");
    if (!recaptcha?.success) {
      return false;
    }

    // 🔍 Look up user
    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) return false;
    if (!user.otpCode || !user.otpExpiresAt) return false;
    if (user.otpExpiresAt < new Date()) return false;
    if (user.otpCode !== otp.trim()) return false;

    // ✅ Mark OTP verified
    await prisma.user.update({
      where: { email },
      data: {
        otpCode: null,
        otpExpiresAt: null,
        otpVerified: true,
      },
    });

    return true;
  } catch (err) {
    logger.error("[otp/verify] verifyOtp error:", err);
    return false;
  }
}

/* --------------------------------------------------
   POST /api/otp/verify
-------------------------------------------------- */
router.post("/", async (req, res) => {
  try {
    const sessionId = req.cookies.otp_session;
    const otp = String(req.body?.otp || "").trim();
    const recaptchaToken = String(req.body?.recaptchaToken || "").trim();

    if (!sessionId) {
      return res.status(400).json({ error: "OTP session missing. You might need to sign out and sign in again." });
    }

    if (!otp) {
      return res.status(400).json({ error: "Missing code." });
    }

    // ✅ Get Redis singleton
    const redis = await getRedis();

    // 🔍 Load OTP session
    const session = await getOtpSession(redis, sessionId);
    if (!session) {
      return res.status(400).json({ error: "OTP session expired." });
    }

    // 🔐 Enforce IP / UA binding
    const okBind = await enforceClientBinding(session, req);
    if (!okBind) {
      return res.status(401).json({ error: "OTP session invalid." });
    }

    // 🔍 Verify OTP
    const isValid = await verifyOtp(
      session.email,
      otp,
      recaptchaToken
    );

    if (!isValid) {
      const attempts = await incrementAttempts(redis, sessionId);

      if (attempts >= MAX_VERIFY_ATTEMPTS) {
        await deleteOtpSession(redis, sessionId);

        res.clearCookie("otp_session", {
          path: "/",
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
        });

        return res.status(429).json({
          error: "Too many incorrect attempts. Please sign in again.",
        });
      }

      return res.status(401).json({ error: "Invalid code." });
    }

    /* --------------------------------------------------
       ✅ SUCCESS
    -------------------------------------------------- */  
    const sessionRaw = await redis.get(`otp_session:${sessionId}`);
    const session2 = JSON.parse(sessionRaw);

    session2.otpVerified = true;

    await redis.set(
      `otp_session:${sessionId}`,
      JSON.stringify(session2),
      { EX: 600 }
    );
    
    await deleteOtpSession(redis, sessionId);

    await redis.del(`otp_session:${otpSessionId}`);
    await redis.del(`otp_meta:${otpSessionId}`);
    await redis.del(`otp_nonce:${otpSessionId}`);

    res.clearCookie("otp_session", {
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });

    return res.json({ ok: true });
  } catch (e) {
    logger.error("[otp/verify] route error:", e);
    return res.status(500).json({ error: "OTP verification failed." });
  }
});

module.exports = router;