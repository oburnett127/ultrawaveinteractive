const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma.cjs");
const bcrypt = require("bcryptjs");
const { getRedis } = require("../lib/redis.cjs");
const { generateSid } = require("../lib/otp.cjs");

const OTP_TTL_SECONDS = 10 * 60; // 10 minutes
const MAX_ATTEMPTS = 5;
const LOCK_TIME_MS = 15 * 60 * 1000; // 15 minutes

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

    if (!user) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    // 🔒 Account lock check
    if (user.lockUntil && user.lockUntil > new Date()) {
      return res.status(429).json({
        error: "Account temporarily locked. Try again later.",
      });
    }

    // ❗ FIX: bcrypt.compare only takes 2 args
    const isValid = await bcrypt.compare(password, user.passwordHash);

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

    // ✅ Reset attempts
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockUntil: null,
      },
    });

    // -----------------------------------------------------
    // 🔑 CREATE OTP SESSION
    // -----------------------------------------------------
    const redis = await getRedis();

    const sessionId = generateSid(24);

    const otpSession = {
      userId: user.id,
      email: user.email,
      attempts: 0,
      maxAttempts: 5,
      verified: false,
      createdAt: Date.now(),
      lastSentAt: 0, // important for resend cooldown
    };

    // ✅ IMPORTANT: match your other routes
    await redis.set(
      `otpSession:${sessionId}`,
      JSON.stringify(otpSession),
      { EX: OTP_TTL_SECONDS }
    );

    // -----------------------------------------------------
    // 🍪 SET COOKIE (THIS is what you asked about)
    // -----------------------------------------------------
    res.cookie("otp_session", sessionId, {
      httpOnly: true,
      secure: true,
      sameSite: process.env.NODE_ENV === "production" ? "lax" : "none",
      path: "/",
      maxAge: OTP_TTL_SECONDS * 1000,
    });

    //sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",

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