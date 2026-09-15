const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { authenticatePassword } = require("../lib/loginAttempts.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { setPreAuthCookie } = require("../lib/authCookies.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const logger = require("../lib/logger.cjs");
const { createOtpSession } = require("../utils/otpSessions.cjs");
const { getUserEpoch } = require("../lib/authSession.cjs");
const { email: normalizeEmail, securityHandler } = require("../lib/securityInput.cjs");

const { requirePassword } = require('../lib/passwordPolicy.cjs');
const router = express.Router();

router.post("/", securityHandler(async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    requirePassword(password);

    const genericError = {
      message: "Invalid email or password.",
    };

    if (!email || !password) {
      return res.status(400).json(genericError);
    }

    const recaptchaToken = req.body.recaptchaToken;

    const safeRecaptchaToken =
      typeof recaptchaToken === "string" ? recaptchaToken.trim() : null;

    if (!safeRecaptchaToken) {
      return res.status(400).json({
        ok: false,
        error: "Missing reCAPTCHA token.",
      });
    }

    const recaptcha = await verifyRecaptchaToken(safeRecaptchaToken, "login");

    if (!recaptcha.success) {
      return res.status(400).json({
        ok: false,
        error: "Failed reCAPTCHA verification.",
      });
    }

    const user = await authenticatePassword(prisma, email, password);
    if (!user) return res.status(401).json(genericError);

    const redis = await getRedis();

    if (!redis?.isReady) {
      logger.error("Redis unavailable during login");

      return res.status(503).json({
        message: "Authentication service temporarily unavailable.",
      });
    }

    const epoch = await getUserEpoch(user.id, redis);
    const preAuthSid = await createOtpSession(redis, user, epoch, req);

    setPreAuthCookie(res, preAuthSid);

    return res.json({
      ok: true,
      message: "Password accepted. OTP verification required.",
      requiresOtp: true,
    });
  })
);

module.exports = router;