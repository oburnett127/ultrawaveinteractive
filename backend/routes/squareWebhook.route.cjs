// /routes/squareWebhook.route.cjs

const { WebhooksHelper } = require("square");
const express = require("express");
const router = express.Router();

const prisma = require("../lib/prisma.cjs");
const logger = require("../lib/logger.cjs");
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
      logger.error(
        "[SquareWebhook] Missing signature key."
      );

      return res
        .status(500)
        .json({ error: "Server misconfiguration" });
    }

    if (!signatureHeader) {
      logger.warn(
        "[SquareWebhook] Missing signature header."
      );

      return res
        .status(401)
        .json({ error: "Missing signature header" });
    }

    if (!Buffer.isBuffer(rawBody)) {
      logger.error(
        "[SquareWebhook] Body is not raw buffer."
      );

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
        logger.error(
          "[SquareWebhook] Signature mismatch."
        );

        return res
          .status(401)
          .json({ error: "Invalid signature" });
      }
    } catch (err) {
      logger.error(
        "[SquareWebhook] Signature verification failed:",
        err.message,
        err.stack
      );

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
      logger.error(
        "[SquareWebhook] Invalid JSON:",
        err.message, err.stack
      );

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
      logger.warn(
        "[SquareWebhook] Invalid payload:",
        event
      );

      return res
        .status(400)
        .json({ error: "Invalid payload" });
    }

    const eventType = event.type;

    const payment =
      event?.data?.object?.payment;

    // logger.info(
    //   `[SquareWebhook] Event received: ${eventType}`
    // );

    // --------------------------------------------------
    // Ignore non-payment events safely
    // --------------------------------------------------
    if (!payment) {
      return res.status(200).json({ ok: true });
    }

    const redis = await getRedis();

    const eventId = event.event_id;

    logger.info(JSON.stringify(event, null, 2));

    if (!eventId) {
      logger.warn("[SquareWebhook] Missing event_id");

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
      logger.info(
        `[SquareWebhook] Duplicate webhook ignored: ${eventId}`
      );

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

    // logger.info(
    //   `[SquareWebhook] Payment ${squarePaymentId} -> ${status}`
    // );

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

      // logger.info(
      //   `[SquareWebhook] DB updated for ${squarePaymentId}`
      // );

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
        logger.warn(
          `[SquareWebhook] Payment not found in DB: ${squarePaymentId}`
        );

        return res.status(200).json({ ok: true });
      }

      console.log('before if status is completed and receipt not sent');
      if ( status === "COMPLETED" && !dbPayment.receiptSent ) {
        try {
          logger.info(`[SquareWebhook] About to send receipt to ${dbPayment.user.email}`
);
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

          //logger.info(`[SquareWebhook] Receipt sent for ${squarePaymentId}`);
        } catch (err) {
          logger.error("[SquareWebhook] Receipt email failed:", err.message, err.stack);
        }
      }
    } catch (err) {
      logger.error("[SquareWebhook] DB update failed:", err.message, err.stack);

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
        logger.info(
          `[SquareWebhook] payment.created`
        );
        break;

      case "payment.updated":
        logger.info(
          `[SquareWebhook] payment.updated`
        );
        break;

      case "payment.canceled":
        logger.info(
          `[SquareWebhook] payment.canceled`
        );
        break;

      default:
        logger.info(
          `[SquareWebhook] Unhandled event: ${eventType}`
        );
        break;
    }

    // --------------------------------------------------
    // ✅ Success
    // --------------------------------------------------
    return res.status(200).json({ ok: true });

  } catch (err) {
    logger.error(
      "[SquareWebhook] Fatal webhook error:",
      err.message, err.stack
    );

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