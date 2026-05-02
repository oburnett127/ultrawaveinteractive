const express = require("express");
const router = express.Router();

const { getRedis } = require("../lib/redis.cjs");

router.get("/", async (req, res) => {
  try {
    console.log("ROUTE:", req.method, req.originalUrl);
    console.log("RAW COOKIE HEADER:", req.headers.cookie);
    console.log("PARSED COOKIES:", req.cookies);

    const redis = await getRedis();
    const sessionId = req.cookies.otp_session;

    if (!sessionId) {
      console.log("❌ NO COOKIE");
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
    console.error("[auth/status] error:", err);
    return res.status(500).json({
      authenticated: false,
      error: "Server error.",
    });
  }
});

module.exports = router;