const { Resend } = require("resend");
const { logSquareWebhook } = require("./squareWebhookLog.cjs");

const resend = new Resend(process.env.RESEND_API_KEY);

// The outbox supplies the entire immutable provider request, never template inputs.
async function sendReceiptEmail({ providerRequest, paymentId, idempotencyKey }) {
  try {
    const response = await resend.emails.send(providerRequest, { idempotencyKey, signal: AbortSignal.timeout(30_000) });
    if (response?.error || !response?.data?.id) {
      throw new Error("Receipt provider did not confirm acceptance");
    }
    return response;

  } catch (err) {
    logSquareWebhook("error", "Receipt provider request failed", { paymentId, error: err });

    throw err;
  }
}

module.exports = {
  sendReceiptEmail,
};