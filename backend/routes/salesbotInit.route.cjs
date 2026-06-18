const express = require("express");
const router = express.Router();
const crypto = require("crypto");

const verifyPuzzle = require("../lib/verifyPuzzle.cjs");
const { getRedis } = require("../lib/redis.cjs");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

router.post("/", asyncHandler(async (req, res) => {
  const sessionId = req.get("X-Salesbot-Session");
  const { nonce } = req.body || {};

  if (!sessionId || typeof sessionId !== "string") {
    return res.status(400).json({
      ok: false,
      error: "Missing salesbot session.",
    });
  }

  if (!nonce || typeof nonce !== "string") {
    return res.status(400).json({
      ok: false,
      error: "Missing puzzle nonce.",
    });
  }

  if (!verifyPuzzle(sessionId, nonce)) {
    return res.status(400).json({
      ok: false,
      error: "Salesbot verification failed.",
    });
  }

  try {
    const redis = await getRedis();

    const token = crypto.randomBytes(32).toString("hex");

    await redis.setEx(
      `salesbotToken:${token}`,
      600,
      sessionId
    );

    return res.json({
      ok: true,
      token,
      sessionId,
    });
  } catch (err) {
    logger.error("[Salesbot Init] error", {
      message: err.message,
      stack: err.stack,
    });

    return res.status(500).json({
      ok: false,
      error: "Server error",
    });
  }
}));

module.exports = router;