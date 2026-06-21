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
    const { sourceId, amount, recaptchaToken } = req.body;

    // --------------------------------------------------
    // Authentication sanity check
    // --------------------------------------------------

    if (!req.auth?.userId) {
      return res.status(401).json({
        error: "Unauthorized",
      });
    }

    // --------------------------------------------------
    // Required fields
    // --------------------------------------------------

    if (
      typeof sourceId !== "string" ||
      typeof amount !== "string" ||
      typeof recaptchaToken !== "string"
    ) {
      return res.status(400).json({
        error: "Invalid request",
      });
    }

    // --------------------------------------------------
    // Origin validation
    // --------------------------------------------------

    const origin = req.headers.origin;

    if (
      origin &&
      origin !== "https://ultrawaveinteractive.com"
    ) {
      return res.status(403).json({
        error: "Invalid origin",
      });
    }

    // --------------------------------------------------
    // reCAPTCHA
    // --------------------------------------------------

    const recaptcha = await verifyRecaptchaToken(
      recaptchaToken.trim(),
      "payment"
    );

    if (!recaptcha.success) {
      logger.warn("Payment reCAPTCHA failure", {
        userId: req.auth.userId,
      });

      return res.status(400).json({
        error: "Failed reCAPTCHA verification",
      });
    }

    // --------------------------------------------------
    // Amount validation
    // --------------------------------------------------

    const cleanedAmount = amount.trim();

    if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
      return res.status(400).json({
        error: "Invalid amount format",
      });
    }

    const amountNumber = Number(cleanedAmount);

    if (!Number.isFinite(amountNumber)) {
      return res.status(400).json({
        error: "Invalid amount",
      });
    }

    const amountCents = Math.round(amountNumber * 100);

    // $5 minimum
    if (amountCents < 500) {
      return res.status(400).json({
        error: "Minimum payment amount is $5.00",
      });
    }

    // $10,000 maximum
    if (amountCents > 1500000) {
      return res.status(400).json({
        error: "Maximum payment exceeded",
      });
    }

    // --------------------------------------------------
    // Duplicate payment protection
    // --------------------------------------------------

    const recentPayment = await prisma.payment.findFirst({
      where: {
        userId: req.auth.userId,
        createdAt: {
          gte: new Date(Date.now() - 30 * 1000),
        },
      },
    });

    if (recentPayment) {
      return res.status(429).json({
        error: "Please wait before making another payment.",
      });
    }

    // --------------------------------------------------
    // Idempotency
    // --------------------------------------------------

    const idempotencyKey = randomUUID();

    // --------------------------------------------------
    // Square Payment
    // --------------------------------------------------

    const response =
      await squareClient.payments.create({
        body: {
          sourceId,
          idempotencyKey,
          amountMoney: {
            amount: amountCents,
            currency: "USD",
          },
        },
      });

    const payment = response?.result?.payment;

    if (!payment?.id) {
      logger.error("Square returned no payment id", {
        userId: req.auth.userId,
      });

      return res.status(500).json({
        error: "Payment processor error",
      });
    }

    // --------------------------------------------------
    // Save payment
    // --------------------------------------------------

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

    logger.info("Payment successful", {
      userId: req.auth.userId,
      paymentId: payment.id,
      amountCents,
    });

    return res.json({
      success: true,
    });
  })
);

module.exports = router;