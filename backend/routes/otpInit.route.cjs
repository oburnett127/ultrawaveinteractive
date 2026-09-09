const express = require('express');
const { getRedis } = require('../lib/redis.cjs');
const { issueNonce } = require('../utils/otpSessions.cjs');
const { securityHandler } = require('../lib/securityInput.cjs');
const router = express.Router();
router.post('/', securityHandler(async (req,res) => {
  res.json({nonce:await issueNonce(await getRedis(),req.cookies?.otp_session,req)});
}));
module.exports = router;
