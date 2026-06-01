const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { comparePassword } = require("../lib/passwords.cjs");
const { generateSid } = require("../lib/otp.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { setPreAuthCookie } = require("../lib/authCookies.cjs");
const { hash, getClientIp, normalizeIp, getUserAgent } = require("../utils/security.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");

const router = express.Router();

const OTP_SESSION_TTL_SECONDS = 10 * 60;

router.post("/", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({
        error: "Missing credentials.",
      });
    }

    const recaptchaToken = req.body.recaptchaToken;

    const safeRecaptchaToken = typeof recaptchaToken === "string" ? recaptchaToken.trim() : null;

    if (!safeRecaptchaToken) {
      return res.status(400).json({ ok: false, error: "Missing reCAPTCHA token." });
    }

    const recaptcha = await verifyRecaptchaToken(safeRecaptchaToken, "register");

    if (!recaptcha.success) {
      return res.status(400).json({
        ok: false,
        error: `Failed reCAPTCHA verification: ${recaptcha.error || "unknown"}`,
      });
    }

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (
      !user ||
      !user.passwordHash ||
      !user.isActive
    ) {
      return res.status(401).json({
        error: "Invalid email or password.",
      });
    }

    const passwordOk = await comparePassword(
      password,
      user.passwordHash
    );

    if (!passwordOk) {
      return res.status(401).json({
        error: "Invalid email or password.",
      });
    }

    // TEMPORARY OTP SESSION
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

    await redis.set(
      `otpSession:${preAuthSid}`,
      JSON.stringify(payload),
      {
        EX: OTP_SESSION_TTL_SECONDS,
      }
    );

    // TEMP COOKIE ONLY
    setPreAuthCookie(res, preAuthSid);

    return res.json({
      ok: true,
      otpRequired: true,
    });
  } catch (err) {
    console.error("auth login error:", err);

    return res.status(500).json({
      error: "Server error.",
    });
  }
});

module.exports = router;