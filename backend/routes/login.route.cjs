const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma.cjs");
const bcrypt = require("bcryptjs");
const { getRedis } = require("../lib/redis.cjs");
const { generateOtp, hashOtp, generateSid } = require("../lib/otp.cjs");
const { setPreAuthCookie } = require("../lib/authCookies.cjs");

const OTP_TTL_SECONDS = 10 * 60; // 10 minutes
const MAX_ATTEMPTS = 5;
const LOCK_TIME_MS = 15 * 60 * 1000; // 15 minutes

router.post("/", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    console.log("📧 EMAIL:", email);

    if (!email || !password) {
      return res.status(400).json({ error: "Missing credentials." });
    }

    const user = await prisma.user.findUnique({
      where: { email },
    });

    // 🔐 Always use generic message
    if (!user) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    // -----------------------------------------------------
    // 🔒 ACCOUNT LOCK CHECK (your improvement preserved)
    // -----------------------------------------------------
    if (user.lockUntil && user.lockUntil > new Date()) {
      return res.status(429).json({
        error: "Account temporarily locked. Try again later.",
      });
    }

    const isValid = await bcrypt.compare(password, user.passwordHash, 12);

    // -----------------------------------------------------
    // ❌ INVALID PASSWORD
    // -----------------------------------------------------
    if (!isValid) {
      const attempts = (user.failedLoginAttempts || 0) + 1;

      let updateData = {
        failedLoginAttempts: attempts,
      };

      if (attempts >= MAX_ATTEMPTS) {
        updateData.lockUntil = new Date(Date.now() + LOCK_TIME_MS);
        updateData.failedLoginAttempts = 0;
      }

      await prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });

      return res.status(401).json({ error: "Invalid email or password." });
    }

    // -----------------------------------------------------
    // ✅ SUCCESS → RESET LOGIN ATTEMPTS
    // -----------------------------------------------------
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockUntil: null,
      },
    });

    // -----------------------------------------------------
    // 🔑 CREATE OTP SESSION (NEW CORE LOGIC)
    // -----------------------------------------------------
    const redis = await getRedis();

    const preAuthSid = generateSid(24);
    const otp = generateOtp();
    const otpHash = await hashOtp(otp);

    const otpSession = {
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
      `otp:${preAuthSid}`,
      JSON.stringify(otpSession),
      { EX: OTP_TTL_SECONDS }
    );

    // -----------------------------------------------------
    // 📧 SEND OTP (replace with your mailer)
    // -----------------------------------------------------
    console.log("📨 OTP (dev only):", otp);
    // await sendOtpEmail(user.email, otp);

    // -----------------------------------------------------
    // 🍪 SET PRE-AUTH COOKIE
    // -----------------------------------------------------
    setPreAuthCookie(res, preAuthSid);

    // -----------------------------------------------------
    // ✅ RESPONSE
    // -----------------------------------------------------
    return res.status(200).json({
      ok: true,
      otpRequired: true,
    });

  } catch (err) {
    console.error("🔥 LOGIN ERROR:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;