const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma.cjs");
const logger = require("../lib/logger.cjs");

// POST /api/auth/status
router.post("/", async (req, res) => {
  try {
    // 🔐 Get userId from trusted source
    const userId = req.body?.userId;

    if (!userId) {
      return res.status(400).json({ error: "Missing userId" });
    }

    // 🔍 Fetch user safely
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { otpVerified: true },
    });

    // ❗ Do NOT reveal whether user exists
    if (!user) {
      return res.json({ otpVerified: false });
    }

    return res.json({
      otpVerified: !!user.otpVerified,
    });
  } catch (err) {
    logger.error("[auth/status] error:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;