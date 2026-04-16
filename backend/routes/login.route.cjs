const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma.cjs");
const bcrypt = require("bcrypt");
const crypto = require("crypto"); // ✅ REQUIRED
const { getRedis } = require("../lib/redis.cjs");

const OTP_SESSION_TTL_SECONDS = 10 * 60; // 10 minutes

// 🔧 Simple helpers (define them here if you don't already have them)
function getClientIp(req) {
  return (
    req.headers["cf-connecting-ip"] ||
    req.headers["x-forwarded-for"] ||
    req.socket.remoteAddress ||
    ""
  );
}

function getUserAgent(req) {
  return req.headers["user-agent"] || "";
}

function hash(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

router.post("/", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    const password = String(req.body.password || "");

    console.log("📥 BODY:", req.body);
    console.log("📧 EMAIL:", email);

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

    // ✅ Reset OTP flag in DB
    await prisma.user.update({
      where: { id: user.id },
      data: { otpVerified: false },
    });

    const redis = await getRedis();

    // ✅ Build session binding
    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    const ipHash = hash(ip);
    const uaHash = hash(ua);

    const sessionId = crypto.randomUUID();

    // ✅ Store session in Redis
    await redis.set(
      `otp_session:${sessionId}`,
      JSON.stringify({
        email: user.email,
        ipHash,
        uaHash,
        createdAt: Date.now(),
        otpVerified: false,
      }),
      { EX: OTP_SESSION_TTL_SECONDS }
    );

    // ✅ SET COOKIE HERE (CRITICAL)
    res.cookie("otp_session", sessionId, {
      httpOnly: true,
      secure: false,        // localhost
      sameSite: "lax",     // required for fetch
      path: "/",
    });

    console.log("✅ COOKIE SET:", sessionId);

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