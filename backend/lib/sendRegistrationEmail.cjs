const { Resend } = require('resend');
const resend = new Resend(process.env.RESEND_API_KEY);
async function sendRegistrationEmail(address, code) {
  return resend.emails.send({
    from: 'Ultrawave Interactive <no-reply@auth.ultrawaveinteractive.com>',
    to: address,
    subject: 'Verify your registration request',
    text: `Your registration code is ${code}. It expires in 5 minutes. Enter it only in the browser where you requested registration using your own chosen password. If you did not request this, ignore this email. Verification does not sign you in or change an existing account.`,
  }, { signal: AbortSignal.timeout(10000) });
}
module.exports = { sendRegistrationEmail };
