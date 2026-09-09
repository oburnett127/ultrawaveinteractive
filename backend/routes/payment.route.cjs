const express = require('express');
const { requireAuth } = require('../guards/requireOtpVerified.cjs');
const verifyRecaptchaToken = require('../lib/verifyRecaptchaToken.cjs');
const { service } = require('../lib/paymentRuntime.cjs');
const { PaymentError } = require('../lib/paymentContract.cjs');
const { logSquareWebhook } = require('../lib/squareWebhookLog.cjs');
const router = express.Router();
function handle(fn) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try { await fn(req, res); }
    catch (error) {
      if (error instanceof PaymentError) return res.status(error.status).json({ error: error.message });
      logSquareWebhook('error', 'Payment operation uncertain; query existing attempt', {});
      return res.status(503).json({ error: 'Payment status is uncertain. Check the existing attempt before making another payment.' });
    }
  };
}
router.get('/review', requireAuth, handle(async (req, res) => {
  res.json({ attempts: await service.reviews(req.auth.userId) });
}));
router.post('/review/:id', requireAuth, handle(async (req, res) => {
  res.json({ attempt: await service.recoverReview(req.params.id, req.auth.userId, req.body?.action, req.body?.squarePaymentId) });
}));
router.get('/latest', requireAuth, handle(async (req, res) => {
  res.json({ attempt: await service.latest(req.auth.userId) });
}));
router.post('/attempts', requireAuth, handle(async (req, res) => {
  res.json({ attempt: await service.createAttempt(req.auth.userId, req.body?.clientRequestId, req.body?.amount) });
}));
router.get('/attempts/:id', requireAuth, handle(async (req, res) => {
  res.json({ attempt: await service.status(req.params.id, req.auth.userId) });
}));
router.post('/attempts/:id/cancel', requireAuth, handle(async (req, res) => {
  res.json({ attempt: await service.cancelReady(req.params.id, req.auth.userId) });
}));
router.post('/attempts/:id/submit', requireAuth, handle(async (req, res) => {
  const attempt = await service.owned(req.params.id, req.auth.userId);
  if (attempt.state !== 'READY') return res.json({ attempt: await service.status(attempt.id, req.auth.userId) });
  const verification = await verifyRecaptchaToken(req.body?.recaptchaToken, 'payment');
  if (!verification.success) throw new PaymentError('reCAPTCHA verification failed.', 403);
  res.json({ attempt: await service.submit(attempt.id, req.auth.userId, req.body?.sourceId) });
}));
// Old clients must not create fresh identities on an HTTP retry.
router.post('/', requireAuth, (_req, res) => res.status(409).json({ error: 'Reload the payment page to use the safe payment attempt flow.' }));
module.exports = router;
