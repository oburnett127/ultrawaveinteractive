const verifySquareSignature = require("../verifySignature.js");
const logger = require("./logger.cjs");

module.exports = async (req, res) => {
  const signature = req.headers["x-square-hmacsha256"];

  if (!signature) {
    logger.warn("Missing Square signature header");
    return res.status(401).send("Unauthorized");
  }

  if (!Buffer.isBuffer(req.body)) {
    logger.warn("Square webhook body is not a buffer");
    return res.status(400).send("Invalid body");
  }

  const rawBody = req.body;

  if (!verifySquareSignature(signature, rawBody)) {
    logger.warn("Invalid Square webhook signature");
    return res.status(401).send("Unauthorized");
  }

  try {
    const event = JSON.parse(rawBody.toString());

    logger.info("Square webhook received", {
      eventType: event?.type,
      eventId: event?.event_id,
    });

    switch (event?.type) {
      case "payment.created":
        logger.info("Square payment created");
        break;

      case "payment.updated":
        logger.info("Square payment updated");
        break;

      default:
        logger.info("Unhandled Square webhook type", {
          eventType: event?.type,
        });
    }

    return res.status(200).send("ok");
  } catch (err) {
    logger.error("Failed to parse Square webhook", {
      error: err.message,
      stack: err.stack,
    });

    return res.status(400).send("Invalid JSON");
  }
};