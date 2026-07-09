const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const prisma = require("../lib/prisma.cjs");
const logger = require("../lib/logger.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { Resend } = require("resend");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

const resend = new Resend(process.env.RESEND_API_KEY);

const FRONTEND_URL =
  process.env.FRONTEND_URL || "https://ultrawaveinteractive.com";

const RESEND_FROM_EMAIL =
  process.env.RESEND_FROM_EMAIL ||
  "Ultrawave Interactive <no-reply@auth.ultrawaveinteractive.com>";

const RESET_TOKEN_TTL_SECONDS = 30 * 60;
const BCRYPT_SALT_ROUNDS = 12;

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function createResetToken() {
  return crypto.randomBytes(32).toString("hex");
}

async function verifyRecaptcha(token, expectedAction) {
  try {
    if (!process.env.RECAPTCHA_SECRET_KEY || !token) {
      return false;
    }

    const params = new URLSearchParams();
    params.append("secret", process.env.RECAPTCHA_SECRET_KEY);
    params.append("response", token);

    const response = await fetch(
      "https://www.google.com/recaptcha/api/siteverify",
      {
        method: "POST",
        body: params,
      }
    );

    const data = await response.json();

    if (!data.success) {
      logger.warn("reCAPTCHA verification failed.", {
        expectedAction,
        errors: data["error-codes"],
      });

      return false;
    }

    if (data.action && data.action !== expectedAction) {
      logger.warn("reCAPTCHA action mismatch.", {
        expectedAction,
        actualAction: data.action,
      });

      return false;
    }

    if (typeof data.score === "number" && data.score < 0.5) {
      logger.warn("Low reCAPTCHA score.", {
        expectedAction,
        score: data.score,
      });

      return false;
    }

    return true;
  } catch (err) {
    logger.error("reCAPTCHA verification error.", {
      message: err.message,
    });

    return false;
  }
}

router.post("/forgot-password", asyncHandler(async (req, res) => {
  console.log("Forgot password route hit");

  const safeResponse = {
    ok: true,
    message:
      "If an account with that email exists, password reset instructions have been sent.",
  };

  try {
    const email = normalizeEmail(req.body?.email);
    const recaptchaToken = req.body?.recaptchaToken;

    if (!isValidEmail(email)) {
      return res.status(200).json(safeResponse);
    }

    const recaptchaOk = await verifyRecaptcha(
      recaptchaToken,
      "forgot_password"
    );

    if (!recaptchaOk) {
      return res.status(400).json({
        ok: false,
        error: "Unable to verify this request. Please try again.",
      });
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return res.status(200).json(safeResponse);
    }

    const rawToken = createResetToken();
    const tokenHash = hashToken(rawToken);
    const requestId = crypto.randomUUID();

    const redis = await getRedis();

    const resetKey = `passwordReset:${tokenHash}`;
    const userLatestKey = `passwordResetLatest:${user.id}`;

    await redis.set(
      resetKey,
      JSON.stringify({
        userId: user.id,
        email: user.email,
        requestId,
        createdAt: Date.now(),
      }),
      {
        EX: RESET_TOKEN_TTL_SECONDS,
      }
    );

    await redis.set(userLatestKey, requestId, {
      EX: RESET_TOKEN_TTL_SECONDS,
    });

    const resetUrl = `${FRONTEND_URL}/reset-password/${rawToken}`;

    await resend.emails.send({
      from: RESEND_FROM_EMAIL,
      to: user.email,
      subject: "Reset your Ultrawave Interactive password",
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6;">
          <h2>Reset your password</h2>
          <p>You requested a password reset for your Ultrawave Interactive account.</p>
          <p>This link expires in 30 minutes.</p>
          <p>
            <a href="${resetUrl}" style="display:inline-block;padding:10px 16px;background:#1a73e8;color:#ffffff;text-decoration:none;border-radius:4px;">
              Reset Password
            </a>
          </p>
          <p>If you did not request this, you can ignore this email.</p>
        </div>
      `,
      text: `Reset your password using this link: ${resetUrl}\n\nThis link expires in 30 minutes.\n\nIf you did not request this, you can ignore this email.`,
    });

    logger.info("Password reset email sent.", {
      userId: user.id,
      email: user.email,
    });

    return res.status(200).json(safeResponse);
  } catch (err) {
    logger.error("Forgot password route error.", {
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