// backend/lib/sendOtpEmail.cjs
const { Resend } = require("resend");

const resend = new Resend(process.env.RESEND_API_KEY);

async function sendOtpEmail(toEmail, otp) {
  try {
    const response = await resend.emails.send({
      from: "Ultrawave Interactive <no-reply@auth.ultrawaveinteractive.com>", // use your verified domain
      to: toEmail,
      subject: "Your OTP Code",
      html: `
        <div>
          <h2>Your OTP Code</h2>
          <p>Your code is:</p>
          <h1>${otp}</h1>
          <p>This code expires in 5 minutes.</p>
        </div>
      `,
    }, { signal: AbortSignal.timeout(10000) });

    return response;
  } catch (err) {
    require("./logger.cjs").error("OTP delivery unavailable");
    throw err;
  }
}

module.exports = { sendOtpEmail };