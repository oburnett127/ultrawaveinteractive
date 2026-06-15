const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const { getRedis } = require("../lib/redis.cjs"); // adjust path
const { hash, normalizeIp, getClientIp, getUserAgent } = require("../utils/security.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const OTP_TTL_SECONDS = 600;
const NONCE_TTL_SECONDS = 120;
const logger = require("../lib/logger.cjs");

router.post("/", asyncHandler(async (req, res) => {
  try {
    const redis = await getRedis();

    let sessionId = req.cookies.otp_session;
    let session;

    const ip = normalizeIp(getClientIp(req));
    const ua = getUserAgent(req);

    const ipHash = hash(ip);
    const uaHash = hash(ua);

    // ----------------------------------------
    // CASE 1: Existing session
    // ----------------------------------------
    if (sessionId) {
      const sessionRaw = await redis.get(`otpSession:${sessionId}`);

      if (sessionRaw) {
        session = JSON.parse(sessionRaw);

        if (session.ipHash !== ipHash || session.uaHash !== uaHash) {
          return res.status(403).json({
            error: "Session validation failed.",
          });
        }

        // ✅ refresh TTL
        await redis.expire(`otpSession:${sessionId}`, OTP_TTL_SECONDS);

        // ✅ refresh cookie
        res.cookie("otp_session", sessionId, {
          httpOnly: true,
          secure: true,
          sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
          maxAge: OTP_TTL_SECONDS * 1000,
          path: "/",
        });

      } else {
        sessionId = null;
      }
    }

    // ----------------------------------------
    // CASE 2: No session → CREATE ONE
    // ----------------------------------------
    if (!sessionId) {
      const email = req.body.email;

      if (!email) {
        return res.status(400).json({
          error: "Email required for OTP start.",
        });
      }

      if (!email) {
        return res.status(400).json({
          error: "Invalid user session.",
        });
      }

      sessionId = crypto.randomUUID();

      const sessionData = {
        email,
        ipHash,
        uaHash,
        createdAt: Date.now(),
        otpVerified: false,
      };

      await redis.set(
        `otpSession:${sessionId}`,
        JSON.stringify(sessionData),
        { EX: OTP_TTL_SECONDS }
      );

      // ✅ set cookie
      res.cookie("otp_session", sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
        maxAge: OTP_TTL_SECONDS * 1000,
        path: "/",
      });
    }

    // ----------------------------------------
    // Generate nonce
    // ----------------------------------------
    const nonce = crypto.randomBytes(32).toString("hex");

    await redis.set(
      `otp_nonce:${sessionId}`,
      nonce,
      { EX: NONCE_TTL_SECONDS }
    );

    return res.json({ ok: true, nonce });

  } catch (e) {
    logger.error("[otp/start] error:", e.message, e.stack);
    return res.status(500).json({
      error: "Failed to start OTP session.",
    });
  }
}));

module.exports = router;