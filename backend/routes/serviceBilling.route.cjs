const express = require('express');
const { requireAuth } = require('../guards/requireOtpVerified.cjs');
const { billing } = require('../lib/serviceBillingRuntime.cjs');
const { trackOperation } = require('../lib/operations.cjs');
const router = express.Router();
router.use(requireAuth);
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!req.auth.isAdmin || !req.auth.isActive) return res.status(403).json({ error: 'Administrator required.' });
  if (!billing) return res.status(503).json({ error: 'Invoice tracking is not configured.' });
  next();
});
for (const path of ['/', '/overdue']) router.get(path, async (req, res) => {
  try {
    const report = await trackOperation(() => billing.report(req.auth.userId, path === '/overdue'));
    res.type('json').send(JSON.stringify(report, (_key, value) => typeof value === 'bigint' ? value.toString() : value));
  } catch { res.status(503).json({ error: 'Billing report unavailable.' }); }
});
module.exports = router;
