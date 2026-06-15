// routes/otpInit.route.cjs
const express = require("express");
const router = express.Router();
const { getRedis } = require("../lib/redis.cjs");
const crypto = require("crypto");
const asyncHandler = require("../lib/asyncHandler.cjs");

const NONCE_TTL_SECONDS = 120;

router.post("/", asyncHandler(async (req, res) => {
  try {
    const redis = await getRedis();

    const sessionId = req.cookies.otp_session;

    if (!sessionId) {
      return res.status(400).json({ error: "Missing OTP session" });
    }

    const sessionKey = `otpSession:${sessionId}`;
    const sessionRaw = await redis.get(sessionKey);

    if (!sessionRaw) {
      return res.status(400).json({ error: "Invalid session" });
    }

    // ✅ Create nonce
    const nonce = crypto.randomUUID();

    // ✅ Store nonce tied to session
    await redis.set(
      `otpNonce:${nonce}`,
      sessionId,
      { EX: NONCE_TTL_SECONDS }
    );

    return res.json({ nonce });
  } catch (err) {
    logger.error("[otp/init] error:", err.message, err.stack);
    res.status(500).json({ error: "Server error" });
  }
}));

module.exports = router;