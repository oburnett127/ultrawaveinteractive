const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const { getRedis } = require("../lib/redis.cjs"); // adjust path
const { hash, getClientIp, getUserAgent } = require("../utils/security.cjs");

const OTP_TTL_SECONDS = 600;
const NONCE_TTL_SECONDS = 120;
const logger = require("../lib/logger.cjs");

router.post("/", async (req, res) => {
  
  console.log("OTP START HIT");
  
  try {
    const redis = await getRedis();

    let sessionId = req.cookies.otp_session;
    let session;

    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    const ipHash = hash(ip);
    const uaHash = hash(ua);

    // ----------------------------------------
    // CASE 1: Existing session
    // ----------------------------------------
    if (sessionId) {
      const sessionRaw = await redis.get(`otp_session:${sessionId}`);

      if (sessionRaw) {
        session = JSON.parse(sessionRaw);

        if (session.ipHash !== ipHash || session.uaHash !== uaHash) {
          return res.status(403).json({
            error: "Session validation failed.",
          });
        }
      } else {
        sessionId = null; // force new session
      }
    }

    // ----------------------------------------
    // CASE 2: No session → CREATE ONE
    // ----------------------------------------
    if (!sessionId) {
      // 🔥 Get user from your existing auth endpoint
      const authRes = await fetch(`${process.env.BACKEND_API_URL}/auth/status`, {
        method: "POST",
        headers: {
          cookie: req.headers.cookie || "", // forward cookies
        },
      });

      if (!authRes.ok) {
        return res.status(401).json({
          error: "Not authenticated.",
        });
      }

      const authData = await authRes.json();
      const email = authData?.user?.email;

      if (!email) {
        return res.status(400).json({
          error: "Invalid user session.",
        });
      }

      // 🔥 Create session
      sessionId = crypto.randomUUID();

      const sessionData = {
        email,
        ipHash,
        uaHash,
        createdAt: Date.now(),
      };

      await redis.set(
        `otp_session:${sessionId}`,
        JSON.stringify({
          email: user.email,
          ipHash,
          uaHash,
          createdAt: Date.now(),
          otpVerified: false, // 🔥 ADD THIS
        }),
        { EX: 600 }
      );

      // 🔥 Set cookie (NOW browser will have it)
      // res.cookie("otp_session", sessionId, {
      //   httpOnly: true,
      //   secure: process.env.NODE_ENV === "production",
      //   sameSite: "none",
      //   path: "/",
      //   maxAge: OTP_TTL_SECONDS * 1000,
      // });
      res.cookie("otp_session", sessionId, {
        httpOnly: true,
        secure: false, // 🔥 localhost
        sameSite: "none", // OK for same-site (3000 → 8080 is still same-site)
        path: "/",
      });
    }

    // ----------------------------------------
    // Generate nonce (always)
    // ----------------------------------------
    const nonce = crypto.randomBytes(32).toString("hex");

    await redis.set(
      `otp_nonce:${sessionId}`,
      nonce,
      { EX: NONCE_TTL_SECONDS }
    );

    return res.json({ ok: true, nonce });

  } catch (e) {
    logger.error("[otp/start] error:", e);
    return res.status(500).json({
      error: "Failed to start OTP session.",
    });
  }
});

module.exports = router;