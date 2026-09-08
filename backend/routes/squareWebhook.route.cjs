// /routes/squareWebhook.route.cjs

const { WebhooksHelper } = require("square");
const express = require("express");
const router = express.Router();

const prisma = require("../lib/prisma.cjs");
const { logSquareWebhook } = require("../lib/squareWebhookLog.cjs");
const asyncHandler  = require("../lib/asyncHandler.cjs");

const { getRedis } = require("../lib/redis.cjs");
const { sendReceiptEmail } = require("../lib/sendReceiptEmail.cjs");

// --------------------------------------------------
// ✅ IMPORTANT
// In app.cjs:
//
// app.use(
//   "/api/webhooks/square",
//   express.raw({ type: "application/json" }),
//   squareWebhookRoute
// );
//
// MUST be before express.json()
// --------------------------------------------------

// Safe global defaults
global.__ACTIVE_WEBHOOKS__ =
  global.__ACTIVE_WEBHOOKS__ || 0;

router.post("/", asyncHandler(async (req, res) => {
  const logContext = {};
  // --------------------------------------------------
  // 🛑 Graceful shutdown protection
  // --------------------------------------------------
  if (global.__SHUTTING_DOWN__) {
    return res.status(503).send("Server shutting down");
  }

  // --------------------------------------------------
  // 📌 Track inflight processing
  // --------------------------------------------------
  global.__ACTIVE_WEBHOOKS__++;

  try {
    const signatureKey =
      process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;

    // ✅ Correct Square header
    const signatureHeader =
      req.headers["x-square-hmacsha256-signature"];

    const rawBody = req.body;

    // --------------------------------------------------
    // ✅ Validate config/body
    // --------------------------------------------------
    if (!signatureKey) {
      logSquareWebhook("error", "Missing signature key", logContext);

      return res
        .status(500)
        .json({ error: "Server misconfiguration" });
    }

    if (!signatureHeader) {
      logSquareWebhook("warn", "Missing signature header", logContext);

      return res
        .status(401)
        .json({ error: "Missing signature header" });
    }

    if (!Buffer.isBuffer(rawBody)) {
      logSquareWebhook("error", "Body is not raw buffer", logContext);

      return res.status(400).json({
        error:
          "Invalid body type. express.raw() required.",
      });
    }

    // --------------------------------------------------
    // 🔐 Verify signature
    // --------------------------------------------------
    try {
      const isValid = await WebhooksHelper.verifySignature({
        requestBody: rawBody.toString("utf8"),
        signatureHeader,
        signatureKey,
        notificationUrl:
          "https://ultrawaveinteractive.com/api/webhooks/square",
      });

      if (!isValid) {
        logSquareWebhook("warn", "Signature mismatch", logContext);

        return res
          .status(401)
          .json({ error: "Invalid signature" });
      }
    } catch (err) {
      logSquareWebhook("error", "Signature verification failed", { ...logContext, error: err });

      return res.status(500).json({
        error: "Signature verification failed",
      });
    }

    // --------------------------------------------------
    // 📦 Parse JSON
    // --------------------------------------------------
    let event;

    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch (err) {
      logSquareWebhook("warn", "Invalid JSON", { ...logContext, error: err });

      return res
        .status(400)
        .json({ error: "Malformed JSON" });
    }

    // --------------------------------------------------
    // ✅ Validate event
    // --------------------------------------------------
    if (
      !event ||
      typeof event !== "object" ||
      !event.type
    ) {
      logSquareWebhook("warn", "Invalid payload", logContext);

      return res
        .status(400)
        .json({ error: "Invalid payload" });
    }

    const eventType = event.type;

    const payment =
      event?.data?.object?.payment;


    // --------------------------------------------------
    // Ignore non-payment events safely
    // --------------------------------------------------
    if (!payment) {
      return res.status(200).json({ ok: true });
    }

    const redis = await getRedis();

    const eventId = event.event_id;

    logContext.eventId = eventId;
    logContext.eventType = eventType;
    logSquareWebhook("info", "Event received", logContext);

    if (!eventId) {
      logSquareWebhook("warn", "Missing event_id", logContext);

      return res.status(400).json({
        error: "Missing event_id",
      });
    }

    const dedupeKey = `square:webhook:${eventId}`;

    // SETNX = set only if not exists
    const alreadyProcessed = await redis.set(
      dedupeKey,
      "1",
      {
        NX: true,
        EX: 60 * 60 * 24, // 24 hours
      }
    );

    if (!alreadyProcessed) {
      logSquareWebhook("info", "Duplicate webhook ignored", logContext);

      return res.status(200).json({
        ok: true,
        duplicate: true,
      });
    }

    const {
      id: squarePaymentId,
      status,
      order_id,
      customer_id,
      updated_at,
      amount_money,
    } = payment;
    logContext.paymentId = squarePaymentId;


    // --------------------------------------------------
    // 💾 Update DB
    // --------------------------------------------------

    try {
      await prisma.payment.updateMany({
        where: {
          squarePaymentId,
        },

        data: {
          status,
          orderId: order_id || null,
          squareCustomerId:
            customer_id || null,

          // ✅ KEEP CENTS
          amount:
            typeof amount_money?.amount ===
            "number"
              ? amount_money.amount
              : undefined,
          cardLast4: payment.card_details.card.last_4,
          cardBrand: payment.card_details.card.card_brand,
          updatedAt: updated_at
            ? new Date(updated_at)
            : undefined,
        },
      });


      const dbPayment =
        await prisma.payment.findFirst({
          where: {
            squarePaymentId,
          },

          include: {
            user: true,
          },
        });

      if (!dbPayment) {
        logSquareWebhook("warn", "Payment not found in DB", logContext);

        return res.status(200).json({ ok: true });
      }

      if ( status === "COMPLETED" && !dbPayment.receiptSent ) {
        try {
          logSquareWebhook("info", "Sending receipt", { ...logContext, localPaymentId: dbPayment.id });
          await sendReceiptEmail({
            to: dbPayment.user.email,
            amountCents: dbPayment.amount,
            paymentId: squarePaymentId,
            customerName: dbPayment.user.name,
            cardLast4:
              payment?.card_details?.card?.last_4 ??
              null,
            cardBrand:
              payment?.card_details?.card?.card_brand ??
              null,
          });

          await prisma.payment.update({
            where: {
              id: dbPayment.id,
            },

            data: {
              receiptSent: true,
            },
          });

        } catch (err) {
          logSquareWebhook("error", "Receipt email failed", { ...logContext, error: err });
        }
      }
    } catch (err) {
      logSquareWebhook("error", "DB update failed", { ...logContext, error: err });

      // Return 200 so Square doesn't endlessly retry
      return res.status(200).json({
        ok: true,
        warning: "DB update failed",
      });
    }

    // --------------------------------------------------
    // ✅ Handle specific event types
    // --------------------------------------------------

    switch (eventType) {
      case "payment.created":
        logSquareWebhook("info", "payment.created", logContext);
        break;

      case "payment.updated":
        logSquareWebhook("info", "payment.updated", logContext);
        break;

      case "payment.canceled":
        logSquareWebhook("info", "payment.canceled", logContext);
        break;

      default:
        logSquareWebhook("info", "Unhandled event", logContext);
        break;
    }

    // --------------------------------------------------
    // ✅ Success
    // --------------------------------------------------
    return res.status(200).json({ ok: true });

  } catch (err) {
    logSquareWebhook("error", "Fatal webhook error", { ...logContext, error: err });

    // IMPORTANT:
    // Returning 200 avoids endless retries
    return res.status(200).json({
      ok: true,
      warning: "Internal processing error",
    });

  } finally {
    // --------------------------------------------------
    // 🧹 Always decrement inflight counter
    // --------------------------------------------------
    global.__ACTIVE_WEBHOOKS__ = Math.max(
      0,
      global.__ACTIVE_WEBHOOKS__ - 1
    );
  }
}));

module.exports = router;