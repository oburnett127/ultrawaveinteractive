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

/* --------------------------------------------------
   Rate limiter (IP-level flood protection)
-------------------------------------------------- */
// const otpLimiter = rateLimit({
//   windowMs: 60 * 1000,
//   max: 5,
//   handler: (req, res) => {
//     return res
//       .status(429)
//       .json({ error: "Too many OTP requests. Try again later." });
//   },
// });

/* --------------------------------------------------
   OTP verification helper
   ✅ RETURNS BOOLEAN ONLY
   ❌ DOES NOT TOUCH res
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
    console.error("[otp/verify] verifyOtp error:", err);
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
    await deleteOtpSession(redis, sessionId);

    res.clearCookie("otp_session", {
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });

    return res.json({ ok: true });
  } catch (e) {
    console.error("[otp/verify] route error:", e);
    return res.status(500).json({ error: "OTP verification failed." });
  }
});

module.exports = router;