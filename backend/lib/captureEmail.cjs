const { Resend } = require('resend');
const { CaptureError } = require('./captureInput.cjs');
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function render(title, fields, replyTo) {
  return {
    from: process.env.EMAIL_FROM,
    to: process.env.SALES_TEAM_EMAIL,
    ...(replyTo ? {replyTo} : {}),
    subject: title,
    html: `<h2>${escapeHtml(title)}</h2>` + fields.map(([label,value]) => `<p><strong>${label}:</strong> ${escapeHtml(value || 'Not provided').replace(/\r?\n/g,'<br>')}</p>`).join(''),
    text: title+'\n\n'+fields.map(([label,value]) => `${label}: ${value || 'Not provided'}`).join('\n'),
  };
}
async function sendCaptureEmail(payload, idempotencyKey, client = new Resend(process.env.RESEND_API_KEY)) {
  // The durable payload includes addresses and rendered content: configuration
  // changes must not change the payload of an already attempted notification.
  let result;
  try { result = await client.emails.send(payload,{idempotencyKey,signal:AbortSignal.timeout(10000)}); }
  catch { throw new CaptureError('Notification delivery is not confirmed. Retry the same submission.',503); }
  if (result?.error || typeof result?.data?.id !== 'string' || !result.data.id) throw new CaptureError('Notification delivery is not confirmed. Retry the same submission.',503);
  return result.data.id;
}
module.exports = {escapeHtml,render,sendCaptureEmail};
