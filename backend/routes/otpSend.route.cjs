const express = require("express");
const router = express.Router();
const rateLimit = require("express-rate-limit");
const prisma = require("../lib/prisma.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const { getTransporter } = require("../lib/mailerOtp.cjs");
const { sanitizeEmail } = require("../lib/sanitizers.cjs");
const { getRedis } = require("../lib/redis.cjs"); // adjust path
const {
  getOtpSession,
  updateOtpSessionMeta,
} = require("../utils/otpSessions.cjs");
const logger = require("../lib/logger.cjs");

const RESEND_COOLDOWN_SECONDS = 30;

function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function sendOtpEmail(email, recaptchaToken) {
  try {
      if (!email) {
          return res.status(400).json({ error: "Email is required." });
      }

      email = sanitizeEmail(email);

      // 🔐 reCAPTCHA v3 Verification
      const recaptcha = await verifyRecaptchaToken(recaptchaToken, "otp");
      if (!recaptcha.success) {
          logger.info('failed recaptcha');
          return res.status(400).json({ error: "Failed reCAPTCHA." });
      }
      
      // Look up the user
      const user = await prisma.user.findUnique({ where: { email } });

      if (!user) {
          return res.status(400).json({ error: "No user found with that email." });
      }

      // Generate new OTP
      const otp = generateOtp();

      await prisma.user.update({
          where: { email },
          data: {
              otpCode: otp,
              otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
              otpVerified: false
          }
      });

      try { 
          const transporter = await getTransporter();

          await transporter.sendMail({
              to: user.email,
              from: process.env.EMAIL_FROM,
              subject: "Your Ultrawave Interactive OTP Code",
              text: `Your OTP (One Time Password) code is: ${otp}\n\nIt expires in 5 minutes.`,
          });
          } catch (err) {
          logger.error("❌ sendMail FAILED:");
          logger.error(err);
          throw err;
        }

      return { ok: true };
  } catch (err) {
      logger.error("OTP SEND ERROR:", err);
      throw { error: "Server error sending OTP." };
  }
}

/* --------------------------------------------------
   POST /api/otp/send
   ✅ idempotent
   ✅ resend-aware
-------------------------------------------------- */
router.post("/", async (req, res) => {
  try {
    const sessionId = req.cookies?.otp_session;
    if (!sessionId) {
      return res.status(400).json({ error: "OTP session missing. You might need to sign out and sign in again." });
    }

    const recaptchaToken = req?.body?.recaptchaToken;
    if (!recaptchaToken) {
      return res.status(400).json({ error: "Recaptcha token missing." });
    }

    const redis = await getRedis();

    const session = await getOtpSession(redis, sessionId);
    if (!session) {
      return res.status(400).json({ error: "OTP session expired." });
    }

    const now = Date.now();
    const lastSentAt = session.lastSentAt || 0;
    const secondsSinceLast = (now - lastSentAt) / 1000;

    // --------------------------------------------------
    // 🛑 Cooldown check (idempotency)
    // --------------------------------------------------
    if (lastSentAt && secondsSinceLast < RESEND_COOLDOWN_SECONDS) {
      return res.json({
        ok: true,
        message: "OTP already recently sent.",
        cooldownRemaining: Math.ceil(
          RESEND_COOLDOWN_SECONDS - secondsSinceLast
        ),
      });
    }

    await sendOtpEmail(session.email, recaptchaToken);

    await updateOtpSessionMeta(redis, sessionId, {
      lastSentAt: now,
    });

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