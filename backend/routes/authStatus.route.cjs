const express = require("express");
const router = express.Router();
const { getRedis } = require("../lib/redis.cjs");

//routes/auth/status.cjs

router.post("/", async (req, res) => {
  try {
    const redis = await getRedis();

    const sessionId = req.cookies.otp_session;

    if (!sessionId) {
      console.log("❌ NO COOKIE");
      return res.status(401).json({ error: "Not authenticated." });
    }

    const sessionRaw = await redis.get(`otp_session:${sessionId}`);

    if (!sessionRaw) {
      console.log("❌ NO REDIS SESSION");
      return res.status(401).json({ error: "Session expired." });
    }

    const session = JSON.parse(sessionRaw);

    // ✅ SAFETY: ensure email exists
    if (!session.email) {
      return res.status(401).json({ error: "Invalid session." });
    }

    console.log("✅ SESSION FOUND:", session.email);

    return res.json({
      user: {
        email: session.email,
      },
      otpVerified: session.otpVerified === true,
    });

  } catch (err) {
    console.error("[auth/status] error:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;