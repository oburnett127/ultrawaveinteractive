const { WebhooksHelper } = require('square');
const express = require('express');
const { service } = require('../lib/paymentRuntime.cjs');
const { PaymentError } = require('../lib/paymentContract.cjs');
const { logSquareWebhook } = require('../lib/squareWebhookLog.cjs');
const router = express.Router();
global.__ACTIVE_WEBHOOKS__ = global.__ACTIVE_WEBHOOKS__ || 0;
router.post('/', async (req, res) => {
  if (global.__SHUTTING_DOWN__) return res.status(503).send('Server shutting down');
  global.__ACTIVE_WEBHOOKS__++;
  try {
    const signatureKey = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
    const signatureHeader = req.headers['x-square-hmacsha256-signature'];
    if (!signatureKey) return res.status(500).json({ error: 'Server misconfiguration' });
    if (!signatureHeader) return res.status(401).json({ error: 'Missing signature header' });
    if (!Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'Raw request body required' });
    const valid = await WebhooksHelper.verifySignature({ requestBody: req.body.toString('utf8'),
      signatureHeader, signatureKey, notificationUrl: 'https://ultrawaveinteractive.com/api/webhooks/square' });
    if (!valid) {
      logSquareWebhook('warn', 'Signature mismatch', {});
      return res.status(401).json({ error: 'Invalid signature' });
    }
    let event;
    try { event = JSON.parse(req.body.toString('utf8')); }
    catch { return res.status(400).json({ error: 'Malformed JSON' }); }
    const result = await service.acceptEvent(event);
    // The MySQL-backed worker owns retries after this durable acknowledgement.
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof PaymentError) return res.status(error.status).json({ error: error.message });
    logSquareWebhook('error', 'Webhook acceptance failed; provider must retry', {});
    return res.status(503).json({ error: 'Webhook not accepted; retry delivery' });
  } finally {
    global.__ACTIVE_WEBHOOKS__ = Math.max(0, global.__ACTIVE_WEBHOOKS__ - 1);
  }
});
module.exports = router;
