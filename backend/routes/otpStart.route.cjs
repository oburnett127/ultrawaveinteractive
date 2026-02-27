const express = require("express");
const router = express.Router();

const { redis } = require("../lib/redisClient.cjs");
const { createOtpSession, cookieOptions } = require("../utils/otpSessions.cjs");

// Example: you should validate the user/password BEFORE calling this.
router.post("/api/otp/start", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ error: "Missing email." });

    const sessionId = await createOtpSession(redis, email, req);

    res.cookie("otp_session", sessionId, cookieOptions());
    return res.json({ ok: true });
  } catch (e) {
    console.error("[otp/start] error:", e);
    return res.status(500).json({ error: "Failed to start OTP session." });
  }
});

module.exports = router;