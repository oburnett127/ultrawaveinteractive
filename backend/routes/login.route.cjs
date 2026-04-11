const express = require("express");
const router = express.Router();
const OTP_SESSION_TTL_SECONDS = 10 * 60; // 10 minutes
const prisma = require("../lib/prisma.cjs");
const bcrypt = require("bcrypt");
const logger = require("../lib/logger.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { hash, getClientIp, getUserAgent } = require("../utils/security.cjs");

router.post("/", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    const password = String(req.body.password || "");

    console.log("📥 BODY:", req.body);
    console.log("📧 EMAIL:", email);
    console.log('password:', password);

    if (!email || !password) {
      console.log("❌ Missing email or password");
      return res.status(400).json({ error: "Missing credentials." });
    }

    const user = await prisma.user.findFirst({
      where: {
        email: {
          equals: email,
        },
      },
    });

    console.log("👤 USER FOUND:", !!user);

    if (!user) {
      console.log("❌ No user found for email");
      return res.status(401).json({ error: "Invalid credentials." });
    }

    console.log("🔐 HASH IN DB:", user.hashedPassword);

    const isValid = await bcrypt.compare(password, user.hashedPassword);

    console.log("🔑 PASSWORD VALID:", isValid);

    if (!isValid) {
      console.log("❌ Password mismatch");
      return res.status(401).json({ error: "Invalid credentials." });
    }

    const redis = await getRedis();

    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    const ipHash = hash(ip);
    const uaHash = hash(ua);

    const sessionId = crypto.randomUUID();

    await redis.set(
      `otp_session:${sessionId}`,
      JSON.stringify({
        email: user.email,
        ipHash,
        uaHash,
        createdAt: Date.now(),
      }),
      { EX: 600 } // 10 minutes
    );

    // 🔥 SET COOKIE HERE
    res.cookie("otp_session", sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      path: "/",
      maxAge: 600 * 1000,
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { otpVerified: false },
    });

    return res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        otpVerified: false,
      },
    });
  } catch (err) {
    console.error("🔥 LOGIN ERROR:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;