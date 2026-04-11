const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const { getRedis } = require("../lib/redis.cjs"); // adjust path
const { hash, getClientIp, getUserAgent } = require("../utils/security.cjs");

const OTP_TTL_SECONDS = 600;
const NONCE_TTL_SECONDS = 120;
const logger = require("../lib/logger.cjs");

router.post("/", async (req, res) => {
  try {
    const redis = await getRedis();

    const sessionId = req.cookies.otp_session;

    if (!sessionId) {
      return res.status(400).json({
        error: "OTP session missing. Please sign in again.",
      });
    }

    // ----------------------------------------
    // Load existing session
    // ----------------------------------------
    const sessionRaw = await redis.get(`otp_session:${sessionId}`);

    if (!sessionRaw) {
      return res.status(400).json({
        error: "OTP session expired. Please sign in again.",
      });
    }

    const session = JSON.parse(sessionRaw);

    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    const ipHash = hash(ip);
    const uaHash = hash(ua);

    // ----------------------------------------
    // Validate session binding
    // ----------------------------------------
    if (session.ipHash !== ipHash || session.uaHash !== uaHash) {
      return res.status(403).json({
        error: "Session validation failed.",
      });
    }

    // ----------------------------------------
    // Generate fresh nonce
    // ----------------------------------------
    const nonce = crypto.randomBytes(32).toString("hex");

    await redis.set(
      `otp_nonce:${sessionId}`,
      nonce,
      { EX: NONCE_TTL_SECONDS }
    );

    return res.json({ ok: true, nonce });

  } catch (e) {
    logger.error("[otp/start] error:", e);
    return res.status(500).json({
      error: "Failed to start OTP session.",
    });
  }
});

module.exports = router;