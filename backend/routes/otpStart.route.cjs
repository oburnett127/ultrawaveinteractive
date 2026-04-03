const express = require("express");
const router = express.Router();
const crypto = require("crypto");

const { getRedis } = require("../lib/redisClient.cjs");
const { hash, getClientIp, getUserAgent } = require("../utils/security.cjs");

const OTP_TTL_SECONDS = 600;
const NONCE_TTL_SECONDS = 120;

router.post("/", otpStartLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!isValidEmail) {
      return res.status(400).json({ error: "Invalid email." });
    }

    const redis = await getRedis();

    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    const ipHash = hash(ip);
    const uaHash = hash(ua);

    // ----------------------------------------
    // Reuse existing session if valid
    // ----------------------------------------
    let sessionId = req.cookies.otp_session;

    if (sessionId) {
      const existingRaw = await redis.get(`otp_session:${sessionId}`);
      if (existingRaw) {
        const existing = JSON.parse(existingRaw);

        if (
          existing.email === email &&
          existing.ipHash === ipHash &&
          existing.uaHash === uaHash
        ) {
          // generate fresh nonce
          const nonce = crypto.randomBytes(32).toString("hex");

          await redis.set(
            `otp_nonce:${sessionId}`,
            nonce,
            { EX: NONCE_TTL_SECONDS }
          );

          return res.json({ ok: true, nonce });
        }
      }
    }

    // ----------------------------------------
    // Create new session
    // ----------------------------------------
    sessionId = crypto.randomUUID();

    const sessionData = {
      email,
      ipHash,
      uaHash,
      createdAt: Date.now(),
    };

    await redis.set(
      `otp_session:${sessionId}`,
      JSON.stringify(sessionData),
      { EX: OTP_TTL_SECONDS }
    );

    // ----------------------------------------
    // Create nonce
    // ----------------------------------------
    const nonce = crypto.randomBytes(32).toString("hex");

    await redis.set(
      `otp_nonce:${sessionId}`,
      nonce,
      { EX: NONCE_TTL_SECONDS }
    );

    res.cookie("otp_session", sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      path: "/",
      maxAge: OTP_TTL_SECONDS * 1000,
    });

    return res.json({ ok: true, nonce });
  } catch (e) {
    logger.error("[otp/start] error:", e);
    return res.status(500).json({ error: "Failed to start OTP session." });
  }
});

module.exports = router;