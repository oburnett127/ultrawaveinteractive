// routes/payment.route.cjs

const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma.cjs");
const { requireAuth } = require('../guards/requireOtpVerified.cjs');
const { randomUUID } = require("crypto");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const { SquareClient } = require("square");

const squareClient = new SquareClient({
  token: process.env.SQUARE_ACCESS_TOKEN,
});

router.post("/", requireAuth, asyncHandler(async (req, res) => {
  try {
    const { sourceId, amount } = req.body;

    if (!sourceId || !amount) {
      return res.status(400).json({ error: "Missing fields" });
    }

    const origin = req.headers.origin;

    if (
      origin !== "https://ultrawaveinteractive.com"
    ) {
      return res
        .status(403)
        .json({ error: "Invalid origin" });
    }

    const recaptchaToken = req.body.recaptchaToken;

    const safeRecaptchaToken = typeof recaptchaToken === "string" ? recaptchaToken.trim() : null;

    if (!safeRecaptchaToken) {
      return res.status(400).json({ ok: false, error: "Missing reCAPTCHA token." });
    }

    const recaptcha = await verifyRecaptchaToken(safeRecaptchaToken, "payment");

    if (!recaptcha.success) {
      return res.status(400).json({
        ok: false,
        error: `Failed reCAPTCHA verification: ${recaptcha.error || "unknown"}`,
      });
    }

    // 🔒 Convert to cents safely
    const amountCents = Math.round(parseFloat(amount) * 100);

    if (!amountCents || amountCents < 100 || amountCents > 1000000 || Number.isNaN(amountCents)) {
      return res.status(400).json({ error: "Invalid amount" });
    }

    // 🔑 Idempotency key
    const idempotencyKey = randomUUID();

    // Optional: block rapid repeat payments
    const recent = await prisma.payment.findFirst({
      where: {
        userId: req.auth.userId,
        createdAt: {
          gte: new Date(Date.now() - 30 * 1000), // last 30 sec
        },
      },
    });

    if (recent) {
      return res.status(429).json({
        error: "Please wait before making another payment.",
      });
    }

    // 💳 Create payment in Square
    const response = await squareClient.payments.create({
      body: {
        sourceId,
        idempotencyKey,
        amountMoney: {
          amount: amountCents,
          currency: "USD",
        },
      },
    });

    const payment = response.result.payment;

    // 💾 Save in DB
    await prisma.payment.create({
      data: {
        userId: req.auth.userId,
        amount: amountCents,
        currency: "USD",
        squarePaymentId: payment.id,
        idempotencyKey,
        status: payment.status,
      },
    });

    res.json({ success: true });

  } catch (err) {
    logger.error("❌ Payment error:", err.message, err.stack);

    res.status(500).json({
      error: "Payment failed",
    });
  }
}));

module.exports = router;