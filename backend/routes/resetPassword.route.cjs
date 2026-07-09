const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const prisma = require("../lib/prisma.cjs");
const logger = require("../lib/logger.cjs");
const { getRedisClient } = require("../lib/redis.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

router.post("/reset-password", asyncHandler(async (req, res) => {
  try {
    const token = String(req.body?.token || "").trim();
    const newPassword = String(req.body?.newPassword || "");
    const recaptchaToken = req.body?.recaptchaToken;

    if (!token || !newPassword) {
      return res.status(400).json({
        ok: false,
        error: "Missing required fields.",
      });
    }

    if (newPassword.length < 12) {
      return res.status(400).json({
        ok: false,
        error: "Password must be at least 12 characters long.",
      });
    }

    const recaptchaOk = await verifyRecaptcha(
      recaptchaToken,
      "reset_password"
    );

    if (!recaptchaOk) {
      return res.status(400).json({
        ok: false,
        error: "Unable to verify this request. Please try again.",
      });
    }

    const tokenHash = hashToken(token);

    const redis = getRedisClient();

    const resetKey = `passwordReset:${tokenHash}`;
    const resetDataRaw = await redis.get(resetKey);

    if (!resetDataRaw) {
      return res.status(400).json({
        ok: false,
        error: "This password reset link is invalid or has expired.",
      });
    }

    const resetData = JSON.parse(resetDataRaw);

    const userLatestKey = `passwordResetLatest:${resetData.userId}`;
    const latestRequestId = await redis.get(userLatestKey);

    if (!latestRequestId || latestRequestId !== resetData.requestId) {
      await redis.del(resetKey);

      return res.status(400).json({
        ok: false,
        error: "This password reset link is invalid or has expired.",
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);

    await prisma.user.update({
      where: {
        id: resetData.userId,
      },
      data: {
        passwordHash,
        failedLoginAttempts: 0,
        lockoutUntil: null,
      },
    });

    await redis.del(resetKey);
    await redis.del(`passwordResetLatest:${resetData.userId}`);

    logger.info("Password reset completed.", {
      userId: resetData.userId,
      email: resetData.email,
    });

    return res.status(200).json({
      ok: true,
      message: "Your password has been reset. You can now sign in.",
    });
  } catch (err) {
    logger.error("Reset password route error.", {
      message: err.message,
      stack: err.stack,
    });

    return res.status(500).json({
      ok: false,
      error: "Something went wrong. Please try again later.",
    });
  }
}));

module.exports = router;