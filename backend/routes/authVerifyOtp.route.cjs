//new version
const express = require("express");
const { getRedis } = require("../lib/redis.cjs");
const { compareOtp, generateSid } = require("../lib/otp.cjs");
const { setAuthCookie, clearPreAuthCookie } = require("../lib/authCookies.cjs");
const { saveAuthSession } = require("../lib/authSession.cjs");
const prisma = require("../lib/prisma.cjs");

const router = express.Router();

router.post("/", async (req, res) => {
  try {
    const code = String(req.body.code || "").trim();

    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({
        error: "Enter a valid 6-digit code.",
      });
    }

    const preAuthSid = req.cookies.otp_session;

    if (!preAuthSid) {
      return res.status(400).json({ error: "OTP session missing." });
    }

    if (!code) {
      return res.status(400).json({ error: "OTP code required." });
    }

    const redis = await getRedis();
    const key = `otpSession:${preAuthSid}`;
    const raw = await redis.get(key);

    if (!raw) {
      return res.status(400).json({ error: "OTP session expired." });
    }

    const otpSession = JSON.parse(raw);

    if (otpSession.used) {
      await redis.del(key);
      return res.status(400).json({ error: "OTP already used." });
    }

    if (otpSession.attempts >= otpSession.maxAttempts) {
      await redis.del(key);
      return res.status(429).json({ error: "Too many invalid attempts." });
    }

    const matches = await compareOtp(code, otpSession.codeHash);

    if (!matches) {
      otpSession.attempts += 1;

      await redis.set(key, JSON.stringify(otpSession), { EX: 10 * 60 });

      return res.status(401).json({ error: "Invalid code." });
    }

    const user = await prisma.user.findUnique({
      where: { id: otpSession.userId },
      select: {
        id: true,
        email: true,
        isAdmin: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      await redis.del(key);
      clearPreAuthCookie(res);
      return res.status(401).json({ error: "User not allowed." });
    }

    const authSid = generateSid(32);

    await saveAuthSession(authSid, {
      userId: user.id,
      email: user.email,
      isAdmin: user.isAdmin,
      createdAt: Date.now(),
    });

    await redis.del(key);

    setAuthCookie(res, authSid);
    clearPreAuthCookie(res);

    return res.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        isAdmin: user.isAdmin,
      },
    });
  } catch (err) {
    console.error("verify otp error:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;