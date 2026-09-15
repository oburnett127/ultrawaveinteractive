const express = require('express');
const { getRedis } = require('../lib/redis.cjs');
const { issueChallenge } = require('../lib/salesbotChallenge.cjs');
const { CaptureError, keys } = require('../lib/captureInput.cjs');
const logger = require('../lib/logger.cjs');
const asyncHandler = require('../lib/asyncHandler.cjs');
const router = express.Router();
router.post('/', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    keys(req.body, []);
    const challenge = await issueChallenge(await getRedis(), req.body);
    return res.json({ ok: true, ...challenge });
  } catch (error) {
    if (!(error instanceof CaptureError)) logger.error('Salesbot challenge unavailable', { category: 'challenge_unavailable' });
    return res.status(error instanceof CaptureError ? error.status : 503).json({ ok: false,
      error: error instanceof CaptureError ? error.message : 'Salesbot unavailable.' });
  }
}));
module.exports = router;
