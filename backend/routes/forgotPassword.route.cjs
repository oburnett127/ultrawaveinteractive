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

const { email: normalizeEmail, SecurityError } = require("../lib/securityInput.cjs");
const verifyRecaptcha = require("../lib/verifyRecaptchaToken.cjs");

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function createResetToken() {
  return crypto.randomBytes(32).toString("hex");
}

router.post("/forgot-password", asyncHandler(async (req, res) => {
  const safeResponse = {
    ok: true,
    message:
      "If an account with that email exists, password reset instructions have been sent.",
  };

  try {
    const email = normalizeEmail(req.body?.email);
    const recaptchaToken = req.body?.recaptchaToken;

    const recaptchaOk = await verifyRecaptcha(
      recaptchaToken,
      "forgot_password"
    );

    if (!recaptchaOk.success) {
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
    });

    return res.status(200).json(safeResponse);
  } catch (err) {
    if (err instanceof SecurityError) return res.status(err.status).json({ ok: false, error: err.message });
    logger.error("Forgot password operation unavailable.");

    return res.status(500).json({
      ok: false,
      error: "Something went wrong. Please try again later.",
    });
  }
}));

module.exports = router;