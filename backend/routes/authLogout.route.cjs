// /routes/authLogout.route.cjs

const express = require("express");
const { getRedis } = require("../lib/redis.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

function getAuthCookieOptions() {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
  };
}

router.post("/", asyncHandler(async (req, res) => {
  const sessionId = req.cookies?.otp_session;

  try {
    if (sessionId) {
      const redis = await getRedis();

      // This must match the Redis key used by getAuthSession()
      await redis.del(`otpSession:${sessionId}`);
    }
  } catch (err) {
    logger.error("Logout Redis cleanup error:", err.message, err.stack);
  }

  res.clearCookie("otp_session", getAuthCookieOptions());

  return res.status(200).json({
    ok: true,
    message: "Logged out successfully.",
  });
}));

module.exports = router;