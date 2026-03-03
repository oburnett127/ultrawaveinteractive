const express = require("express");
const { loginUser } = require("../services/login.service.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { createOtpSession, cookieOptions } = require("../utils/otpSessions.cjs");

const router = express.Router();
const OTP_SESSION_TTL_SECONDS = 10 * 60; // 10 minutes

router.post("/", async (req, res) => {
  try {
    //console.log('begin login route');

    const user = await loginUser(req.body);

    //console.log('before getRedis');

    // 🚀 NEW — create OTP session after password success
    //const redis = await getRedis();

    //console.log('before createOtpSession');

    //const sessionId = await createOtpSession(redis, user.email, req);

    //console.log('before setting otp_session cookie');

    // 🍪 Set httpOnly cookie
    //console.log("[otp] setting otp_session", { sessionId, ttl: OTP_SESSION_TTL_SECONDS, nodeEnv: process.env.NODE_ENV });

    //res.cookie("otp_session", sessionId, cookieOptions());

    //console.log("[otp] Set-Cookie header now:", res.getHeader("Set-Cookie"));

    //console.log('login route before returning 200');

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

    //console.log('login route catch before returning 401');

    return res.status(401).json({ error: err.message });
  }
});

module.exports = router;