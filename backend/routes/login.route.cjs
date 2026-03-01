const express = require("express");
const { loginUser } = require("../services/login.service.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { createOtpSession, cookieOptions } = require("../utils/otpSessions.cjs");

const router = express.Router();

router.post("/", async (req, res) => {
  try {
    const user = await loginUser(req.body);

    // 🚀 NEW — create OTP session after password success
    const redis = await getRedis();
    const sessionId = await createOtpSession(redis, user.email, req);

    // 🍪 Set httpOnly cookie
    res.cookie("otp_session", sessionId, cookieOptions());

    return res.status(200).json({
      id: user.id,
      email: user.email,
      otpVerified: false,   // force gate
      otpRequired: true,    // ⭐ tells frontend what to do
    });
  } catch (err) {
    if (err.code === "LOCKED") {
      return res.status(423).json({ error: err.message });
    }

    return res.status(401).json({ error: err.message });
  }
});

module.exports = router;