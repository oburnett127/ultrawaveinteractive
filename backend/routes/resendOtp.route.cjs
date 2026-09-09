// Resends use the same nonce, cooldown, and absolute lifetime as initial sends.
const express = require('express');
const send = require('./otpSend.route.cjs');
const router = express.Router();
router.use('/resend-otp',send); // Preserve the previously mounted legacy suffix.
router.use('/',send);
module.exports = router;
