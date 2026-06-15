const express = require("express");
const router = express.Router();
const { getRedis } = require("../lib/redis.cjs");
const { generateOtp, hashOtp } = require("../lib/otp.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

router.post("/resend-otp", asyncHandler(async (req, res) => {
  try {
    const preAuthSid = req.cookies.otp_session;
    if (!preAuthSid) {
      return res.status(400).json({ error: "OTP session missing." });
    }

    const redis = await getRedis();
    const key = `otpSession:${sessionId}`;
    const raw = await redis.get(key);

    if (!raw) {
      return res.status(400).json({ error: "OTP session expired." });
    }

    const session = JSON.parse(raw);

    const now = Date.now();
    if (session.lastSentAt && now - session.lastSentAt < 30000) {
      return res.status(429).json({ error: "Wait before resending." });
    }

    const otp = generateOtp();
    session.codeHash = await hashOtp(otp);
    session.lastSentAt = now;

    await redis.set(key, JSON.stringify(session), { EX: 600 });

    return res.json({ ok: true });
  } catch (err) {
    logger.error(err.message, err.stack);
    res.status(500).json({ error: "Server error." });
  }
}));

module.exports = router;