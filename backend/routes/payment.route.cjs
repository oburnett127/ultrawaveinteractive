// routes/payment.route.cjs

const express = require("express");
const router = express.Router();

const prisma = require("../lib/prisma.cjs");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");

const { requireAuth } = require("../guards/requireOtpVerified.cjs");
const { randomUUID } = require("crypto");

const { SquareClient } = require("square");

const squareClient = new SquareClient({
  token: process.env.SQUARE_ACCESS_TOKEN,
});

router.post(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    logger.info(
      "Payment request from user %d",
      req.auth.userId
    );

    const { sourceId, amount, recaptchaToken } = req.body;

    if (!req.auth?.userId) {
      return res.status(401).json({
        error: "Unauthorized",
      });
    }

    if (!sourceId) {
      return res.status(400).json({
        error: "Missing payment source.",
      });
    }

    const amountNumber = Number(amount);

    if (!Number.isFinite(amountNumber)) {
      return res.status(400).json({
        error: "Invalid payment amount.",
      });
    }

    const amountInCents = Math.round(amountNumber * 100);

    if (amountInCents < 500) {
      return res.status(400).json({
        error: "Invalid payment amount.",
      });
    }

    const recaptchaResult = await verifyRecaptchaToken(
      recaptchaToken,
      "payment"
    );

    if (!recaptchaResult.success) {
      return res.status(403).json({
        error: "reCAPTCHA verification failed.",
      });
    }

    const idempotencyKey = randomUUID();

    const squarePayment = await squareClient.payments.create({
      sourceId,
      idempotencyKey,
      amountMoney: {
        amount: BigInt(amountInCents),
        currency: "USD",
      },
      autocomplete: true,
    });

    const payment = squarePayment.payment;

    await prisma.payment.create({
      data: {
        userId: req.auth.userId,
        amount: amountInCents,
        currency: "USD",
        squarePaymentId: payment.id,
        idempotencyKey,
        status: payment.status,
        cardBrand: payment.cardDetails?.card?.cardBrand || null,
        cardLast4: payment.cardDetails?.card?.last4 || null,
      },
    });

    return res.json({
      ok: true,
      paymentId: payment.id,
      status: payment.status,
    });
  })
);

module.exports = router;