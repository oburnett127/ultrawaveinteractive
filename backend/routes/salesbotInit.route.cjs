const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const verifyPuzzle = require('../lib/verifyPuzzle.cjs');
const { getRedis } = require("../lib/redis.cjs");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

router.post("/", asyncHandler(async (req, res) => {
  try {
    const sessionId = req.get("X-Salesbot-Session");
    const { nonce } = req.body;

    if (!sessionId || !nonce) {
      return res.status(400).json({ error: "Missing puzzle parameters" });
    }

    if (!verifyPuzzle(sessionId, nonce)) {
      return res.status(400).json({ error: "verification failed" });
    }

    const redis = await getRedis();

    const token = crypto.randomBytes(32).toString("hex");

    await redis.set(`salesbotToken:${token}`, sessionId, "EX", 600);

    res.json({ token });

  } catch (err) {
    logger.error("[Salesbot Init] error:", err.message, err.stack);
    res.status(500).json({ error: "Server error" });
  }
}));

module.exports = router;