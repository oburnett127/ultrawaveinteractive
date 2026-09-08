const { Resend } = require("resend");
const { logSquareWebhook } = require("./squareWebhookLog.cjs");

const resend = new Resend(process.env.RESEND_API_KEY);

async function sendReceiptEmail({
  to,
  amountCents,
  paymentId,
  customerName,
  cardLast4,
  cardBrand
}) {
  try {
    const amountFormatted = (
      amountCents / 100
    ).toFixed(2);

    const response = await resend.emails.send({
      from:
        "Ultrawave Interactive <no-reply@auth.ultrawaveinteractive.com>",

      to,

      subject: "Payment Receipt - Ultrawave Interactive",

      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6;">
          <h2>Payment Receipt</h2>

          <p>Thank you for your payment.</p>

          <table style="border-collapse: collapse;">
            <tr>
              <td style="padding: 8px;"><strong>Payment ID:</strong></td>
              <td style="padding: 8px;">${paymentId}</td>
            </tr>

            <tr>
              <td style="padding: 8px;"><strong>Amount:</strong></td>
              <td style="padding: 8px;">$${amountFormatted} USD</td>
            </tr>

            <tr>
              <td style="padding: 8px;"><strong>Customer Name:</strong></td>
              <td style="padding: 8px;">$${customerName}</td>
            </tr>

            <tr>
              <td style="padding: 8px;"><strong>Card Brand:</strong></td>
              <td style="padding: 8px;">$${cardBrand}</td>
            </tr>

            <tr>
              <td style="padding: 8px;"><strong>Card Last 4:</strong></td>
              <td style="padding: 8px;">$${cardLast4}</td>
            </tr>
          </table>

          <p>
            If you have questions regarding this payment,
            please contact Ultrawave Interactive.
          </p>

          <br />

          <p>
            Ultrawave Interactive<br />
            ultrawaveinteractive.com
          </p>
        </div>
      `,
    });

    return response;

  } catch (err) {
    logSquareWebhook("error", "Receipt provider request failed", { paymentId, error: err });

    throw err;
  }
}

module.exports = {
  sendReceiptEmail,
};