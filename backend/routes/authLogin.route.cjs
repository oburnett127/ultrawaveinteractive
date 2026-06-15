const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { comparePassword } = require("../lib/passwords.cjs");
const { generateSid } = require("../lib/otp.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { setPreAuthCookie } = require("../lib/authCookies.cjs");
const { hash, getClientIp, normalizeIp, getUserAgent } = require("../utils/security.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const logger = require("../lib/logger.cjs");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { safeUser, clean } = require("../lib/safeLog.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

const OTP_SESSION_TTL_SECONDS = 10 * 60;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

router.post("/", asyncHandler(async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    const password = String(req.body.password || "");

    const genericError = {
      message: "Invalid email or password.",
    };

    if (!email || !password) {
      return res.status(400).json(genericError);
    }

    const recaptchaToken = req.body.recaptchaToken;

    const safeRecaptchaToken =
      typeof recaptchaToken === "string"
        ? recaptchaToken.trim()
        : null;

    if (!safeRecaptchaToken) {
      return res.status(400).json({
        ok: false,
        error: "Missing reCAPTCHA token.",
      });
    }

    const recaptcha = await verifyRecaptchaToken(
      safeRecaptchaToken,
      "login"
    );

    if (!recaptcha.success) {
      return res.status(400).json({
        ok: false,
        error: "Failed reCAPTCHA verification.",
      });
    }

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      return res.status(401).json(genericError);
    }

    if (!user.isActive) {
      return res.status(403).json({
        message: "This account is not active.",
      });
    }

    const now = new Date();

    const lockoutIsActive =
      user.lockoutUntil && user.lockoutUntil > now;

    if (lockoutIsActive) {
      return res.status(423).json({
        message:
          "Too many failed login attempts. Please try again later.",
      });
    }

    const lockoutExpired =
      user.lockoutUntil && user.lockoutUntil <= now;

    const currentFailedAttempts = lockoutExpired
      ? 0
      : user.failedLoginAttempts || 0;

    const passwordMatches = await comparePassword(
      password,
      user.passwordHash
    );

    if (!passwordMatches) {
      const failedAttempts = currentFailedAttempts + 1;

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
          ...safeUser({
            emailHash: user.email,
          }),
          failedAttempts,
          lockoutUntil,
        });

        return res.status(423).json({
          message:
            "Too many failed login attempts. Please try again later.",
        });
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: failedAttempts,
          lockoutUntil: null,
        },
      });

      return res.status(401).json(genericError);
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockoutUntil: null,
      },
    });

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

    setPreAuthCookie(res, preAuthSid);

    return res.json({
      ok: true,
      message: "Password accepted. OTP verification required.",
      requiresOtp: true,
    });
  } catch (err) {
    logger.error("Login error", {
      message: err.message,
      stack: err.stack,
    });

    return res.status(500).json({
      message: "Unable to login right now.",
    });
  }
}));

module.exports = router;