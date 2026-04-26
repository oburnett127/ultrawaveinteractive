//new version
const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { comparePassword } = require("../lib/passwords.cjs");
const { generateOtp, hashOtp, generateSid } = require("../lib/otp.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { setPreAuthCookie } = require("../lib/authCookies.cjs");
// const { verifyRecaptcha } = require("../lib/recaptcha.cjs");
// const { sendOtpEmail } = require("../lib/mailer.cjs");

const router = express.Router();
const OTP_TTL_SECONDS = 10 * 60;

router.post("/", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({ error: "Missing credentials." });
    }

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user || !user.passwordHash || !user.isActive) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const ok = await comparePassword(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const redis = await getRedis();

    const preAuthSid = generateSid(24);
    const otp = generateOtp();
    const otpHash = await hashOtp(otp);

    const payload = {
      userId: user.id,
      email: user.email,
      codeHash: otpHash,
      attempts: 0,
      maxAttempts: 5,
      used: false,
      createdAt: Date.now(),
      lastSentAt: Date.now(),
    };

    await redis.set(
      `otpSession:${preAuthSid}`,
      JSON.stringify(payload),
      { EX: OTP_TTL_SECONDS }
    );

    // await sendOtpEmail(user.email, otp);
    console.log("OTP for dev:", otp);

    setPreAuthCookie(res, preAuthSid);

    return res.json({
      ok: true,
      otpRequired: true,
    });
  } catch (err) {
    console.error("auth login error:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;