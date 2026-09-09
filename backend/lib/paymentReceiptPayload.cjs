function buildReceiptPayload({ to, amountCents, paymentId, customerName, cardLast4, cardBrand }) {
    const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
    const amountFormatted = (
      amountCents / 100
    ).toFixed(2);

    return {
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
              <td style="padding: 8px;">${escape(paymentId)}</td>
            </tr>

            <tr>
              <td style="padding: 8px;"><strong>Amount:</strong></td>
              <td style="padding: 8px;">$${amountFormatted} USD</td>
            </tr>

            <tr>
              <td style="padding: 8px;"><strong>Customer Name:</strong></td>
              <td style="padding: 8px;">$${escape(customerName)}</td>
            </tr>

            <tr>
              <td style="padding: 8px;"><strong>Card Brand:</strong></td>
              <td style="padding: 8px;">$${escape(cardBrand)}</td>
            </tr>

            <tr>
              <td style="padding: 8px;"><strong>Card Last 4:</strong></td>
              <td style="padding: 8px;">$${escape(cardLast4)}</td>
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
    };

}
module.exports = { buildReceiptPayload };
