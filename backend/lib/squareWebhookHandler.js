const verifySquareSignature = require("../verifySignature.js");
const logger = require("./logger.cjs");

module.exports = (req, res) => {
  const signature = req.headers["x-square-hmacsha256"];
  const rawBody = req.body; // raw buffer from express.raw()

  if (!verifySquareSignature(signature, rawBody)) {
    logger.warn("❌ Invalid Square webhook signature");
    return res.status(401).send("Unauthorized");
  }

  try {
    const event = JSON.parse(rawBody.toString());

    logger.info("✅ Square webhook event verified:", event?.type);

    // Handle specific event types if needed
    if (event?.type === "payment.created") {
      const payment = event.data?.object?.payment;
      logger.info("💵 Payment Info:", payment?.amount_money);
    }

    return res.status(200).send("ok");
  } catch (err) {
    logger.error("❌ Failed to parse webhook:", err.message, err.stack);
    return res.status(400).send("Invalid JSON");
  }
};
