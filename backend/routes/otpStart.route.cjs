const express = require("express");
const router = express.Router();

const { getRedis } = require("../lib/redis.cjs");
const { createOtpSession, cookieOptions } = require("../utils/otpSessions.cjs");

// Example: you should validate the user/password BEFORE calling this.
router.post("/api/otp/start", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    if (!email || !email.includes("@")) {
      return res.status(400).json({ error: "Invalid email." });
    }

    // ✅ Get singleton Redis client properly
    const redis = await getRedis();

    // ✅ Create OTP session
    const sessionId = await createOtpSession(redis, email, req);

    // ✅ Set secure cookie
    res.cookie("otp_session", sessionId, cookieOptions());

    return res.json({ ok: true });
  } catch (e) {
    console.error("[otp/start] error:", e);
    return res.status(500).json({ error: "Failed to start OTP session." });
  }
});

module.exports = router;