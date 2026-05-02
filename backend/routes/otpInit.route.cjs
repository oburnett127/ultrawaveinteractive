// routes/otpInit.route.cjs
const express = require("express");
const router = express.Router();
const { getRedis } = require("../lib/redis.cjs");
const crypto = require("crypto");

const NONCE_TTL_SECONDS = 120;

router.post("/", async (req, res) => {
  try {

    console.log("ROUTE:", req.method, req.originalUrl);
    console.log("RAW COOKIE HEADER:", req.headers.cookie);
    console.log("PARSED COOKIES:", req.cookies);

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
    console.error("[otp/init] error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;