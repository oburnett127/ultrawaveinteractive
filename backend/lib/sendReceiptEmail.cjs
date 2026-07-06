const { Resend } = require("resend");
const logger = require("../lib/logger.cjs");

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
    logger.info("sendReceiptEmail() called");

    const amountFormatted = (
      amountCents / 100
    ).toFixed(2);

    logger.info("Calling Resend API...");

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

    logger.info(response);

    return response;

  } catch (err) {
    logger.error(
      "❌ Failed to send receipt email:",
      err.message, err.stack
    );

    throw err;
  }
}

module.exports = {
  sendReceiptEmail,
};