const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { comparePassword } = require("../lib/passwords.cjs");
const { generateSid } = require("../lib/otp.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { setPreAuthCookie } = require("../lib/authCookies.cjs");
const { hash, getClientIp, normalizeIp, getUserAgent } = require("../utils/security.cjs");

const router = express.Router();

const OTP_SESSION_TTL_SECONDS = 10 * 60;

router.post("/", async (req, res) => {
  try {

    console.log("ROUTE:", req.method, req.originalUrl);
    console.log("RAW COOKIE HEADER:", req.headers.cookie);
    console.log("PARSED COOKIES:", req.cookies);

    console.log("authLogin ROUTE HIT!!!");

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

    const passwordOk = await comparePassword(password, user.passwordHash);

    if (!passwordOk) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const redis = await getRedis();
    const preAuthSid = generateSid(24);

    const payload = {
      userId: user.id,
      email: user.email,
      isAdmin: user.isAdmin,
      ipHash: hash(normalizeIp(getClientIp(req))),
      uaHash: hash(getUserAgent(req)),
      otpVerified: false,
      codeHash: null,
      codeExpiresAt: null,
      attempts: 0,
      maxAttempts: 5,
      createdAt: Date.now(),
      lastSentAt: 0,
    };

    await redis.set(`otpSession:${preAuthSid}`, JSON.stringify(payload), {
      EX: OTP_SESSION_TTL_SECONDS,
    });

    setPreAuthCookie(res, preAuthSid);

    console.log("HEADERS BEFORE SEND:", res.getHeaders());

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