const express = require("express");
const router = express.Router();

let redis;

const rateLimit = require("express-rate-limit");
const prisma = require("../lib/prisma.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const { getTransporter } = require("../lib/mailerOtp.cjs");
const { sanitizeEmail } = require("../lib/sanitizers.cjs");
const { createRedisClient } = require("../lib/redisClient.cjs");
const {
  getOtpSession,
  enforceClientBinding,
  canResend,
  setResendCooldown,
} = require("../utils/otpSessions.cjs");

const otpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  handler: (req, res) => {
    return res.status(429).json({ error: "Too many OTP requests. Try again later." });
  },
});

function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function sendOtpEmail(email, recaptchaToken) {
  try {
      if (!email) {
          return res.status(400).json({ error: "Email is required." });
      }

      email = sanitizeEmail(email);

      //console.log("🔍 Received token from client:", req.body.recaptchaToken);
      //console.log("🔍 req.body:", req.body);
      //console.log('before verifyRecaptchaToken call');

      // 🔐 reCAPTCHA v3 Verification
      const recaptcha = await verifyRecaptchaToken(recaptchaToken, "otp");
      if (!recaptcha.success) {
          console.log('failed recaptcha');
          return res.status(400).json({ error: "Failed reCAPTCHA." });
      }

      //console.log('before running findUnique');
      
      // Look up the user
      const user = await prisma.user.findUnique({ where: { email } });

      if (!user) {
          return res.status(400).json({ error: "No user found with that email." });
      }

      //console.log('before generateOtp call');

      // Generate new OTP
      const otp = generateOtp();

      //console.log('before prisma.user.update call');

      await prisma.user.update({
          where: { email },
          data: {
              otpCode: otp,
              otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
              otpVerified: false
          }
      });

      //console.log('before getTransporter call');

      try { 
          const transporter = await getTransporter();

          //console.log("before send mail call");

          //console.log("user.email is:", user.email);
          //console.log("EMAIL_FROM is:", process.env.EMAIL_FROM);

          await transporter.sendMail({
              to: user.email,
              from: process.env.EMAIL_FROM,
              subject: "Your Ultrawave Interactive OTP Code",
              text: `Your OTP code is: ${otp}\n\nIt expires in 5 minutes.`,
          });
          } catch (err) {
          console.error("❌ sendMail FAILED:");
          console.error(err);
          throw err;
        }

      return res.json({ ok: true });
  } catch (err) {
      console.error("OTP SEND ERROR:", err);
      return res.status(500).json({ error: "Server error sending OTP." });
  }
}

router.post("/", otpLimiter, async (req, res) => {
  try {
    redis = createRedisClient();

    let { recaptchaToken } = req.body;

    const sessionId = req.cookies.otp_session;
    if (!sessionId) return res.status(400).json({ error: "OTP session missing." });

    const session = await getOtpSession(redis, sessionId);
    if (!session) return res.status(400).json({ error: "OTP session expired." });

    const okBind = await enforceClientBinding(session, req);
    if (!okBind) return res.status(401).json({ error: "OTP session invalid." });

    const resend = await canResend(redis, sessionId);
    if (!resend.ok) {
      return res.status(429).json({ error: `Please wait ${resend.retryAfterSeconds}s before resending.` });
    }

    await sendOtpEmail(session.email, recaptchaToken);
    await setResendCooldown(redis, sessionId);

    return res.json({ ok: true });
  } catch (e) {
    console.error("[otp/send] error:", e);
    return res.status(500).json({ error: "Failed to send OTP." });
  }
});

module.exports = router;