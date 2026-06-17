const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { comparePassword } = require("../lib/passwords.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { setPreAuthCookie } = require("../lib/authCookies.cjs");
const {
  hash,
  getClientIp,
  normalizeIp,
  getUserAgent,
} = require("../utils/security.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const logger = require("../lib/logger.cjs");
const { safeUser } = require("../lib/safeLog.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");
const { randomUUID } = require("crypto");

const router = express.Router();

const OTP_SESSION_TTL_SECONDS = 10 * 60;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

router.post("/", asyncHandler(async (req, res) => {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

  console.log('lemons');

    const genericError = {
      message: "Invalid email or password.",
    };

    if (!email || !password) {
      return res.status(400).json(genericError);
    }

    if (email.length > 254 || password.length > 1000) {
      return res.status(400).json(genericError);
    }

    console.log('plumbs');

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

    console.log('mango');

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user || !user.isActive) {
      return res.status(401).json(genericError);
    }

    const now = new Date();

    if (user.lockoutUntil && user.lockoutUntil > now) {
      return res.status(401).json(genericError);
    }


console.log('apricots');

    const lockoutExpired = user.lockoutUntil && user.lockoutUntil <= now;

    const currentFailedAttempts = lockoutExpired
      ? 0
      : user.failedLoginAttempts || 0;

    const passwordMatches = await comparePassword(password, user.passwordHash);

    if (!passwordMatches) {
      const failedAttempts = currentFailedAttempts + 1;

console.log('avacado');

      if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
        const lockoutUntil = new Date(
          Date.now() + LOCKOUT_MINUTES * 60 * 1000
        );

        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: failedAttempts,
            lockoutUntil,
          },
        });

        logger.warn("Account locked after failed logins", {
          userId: user.id,
          ...safeUser({ emailHash: user.email }),
          failedAttempts,
          lockoutUntil,
        });

        console.log('bananas');

        return res.status(423).json({
          message: "Too many failed login attempts. Please try again later.",
        });
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: failedAttempts,
          lockoutUntil: null,
        },
      });

console.log('limes');

      logger.warn("Failed login attempt", {
        ...safeUser({ emailHash: email }),
        ipHash: hash(normalizeIp(getClientIp(req))),
      });

      return res.status(401).json(genericError);
    }

console.log('pineapple');

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockoutUntil: null,
      },
    });

    logger.info("Password verified, OTP required", {
      userId: user.id,
    });

    const redis = await getRedis();

console.log('cherries');

    if (!redis?.isReady) {
      logger.error("Redis unavailable during login");

      return res.status(503).json({
        message: "Authentication service temporarily unavailable.",
      });
    }

console.log('carrots');

    const preAuthSid = randomUUID();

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

console.log('green beans');

    await redis.set(`otpSession:${preAuthSid}`, JSON.stringify(payload), {
      EX: OTP_SESSION_TTL_SECONDS,
    });

    setPreAuthCookie(res, preAuthSid);

console.log('peanuts');

    return res.json({
      ok: true,
      message: "Password accepted. OTP verification required.",
      requiresOtp: true,
    });
  })
);

module.exports = router;