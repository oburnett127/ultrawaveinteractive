// routes/payment.route.cjs

const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma.cjs");
const requireAuth = require("../middleware/requireAuth.cjs");
const { randomUUID } = require("crypto");
const { sendReceiptEmail } = require("../lib/sendReceiptEmail.cjs");

const { Client, Environment } = require("square");

const squareClient = new Client({
  accessToken: process.env.SQUARE_ACCESS_TOKEN,
  environment: Environment.Production, // change to Sandbox if testing
});

router.post("/", requireAuth, async (req, res) => {
  try {
    const { sourceId, amount } = req.body;

    if (!sourceId || !amount) {
      return res.status(400).json({ error: "Missing fields" });
    }

    // 🔒 Convert to cents safely
    const amountCents = Math.round(parseFloat(amount) * 100);

    if (!amountCents || amountCents < 500 || amountCents > 1000000 || Number.isNaN(amountCents)) {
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
    const response = await squareClient.paymentsApi.createPayment({
      sourceId,
      idempotencyKey,
      amountMoney: {
        amount: amountCents,
        currency: "USD",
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
    console.error("❌ Payment error:", err);

    res.status(500).json({
      error: "Payment failed",
    });
  }
});

module.exports = router;