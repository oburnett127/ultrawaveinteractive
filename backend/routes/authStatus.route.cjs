const express = require("express");
const router = express.Router();

const { getRedis } = require("../lib/redis.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

router.get("/", asyncHandler(async (req, res) => {
  try {
    const redis = await getRedis();
    const sessionId = req.cookies.otp_session;

    if (!sessionId) {
      return res.status(401).json({
        authenticated: false,
        error: "Not authenticated.",
      });
    }

    const raw = await redis.get(`otpSession:${sessionId}`);

    if (!raw) {
      return res.status(401).json({
        authenticated: false,
        error: "Session expired.",
      });
    }

    const session = JSON.parse(raw);

    if (!session.otpVerified) {
      return res.status(403).json({
        authenticated: false,
        error: "OTP not verified.",
      });
    }

    return res.json({
      authenticated: true,
      user: {
        id: session.userId,
        email: session.email,
        isAdmin: session.isAdmin,
      },
    });
  } catch (err) {
    logger.error("[auth/status] error:", err.message, err.stack);
    return res.status(500).json({
      authenticated: false,
      error: "Server error.",
    });
  }
}));

module.exports = router;