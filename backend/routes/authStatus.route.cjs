const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma.cjs");

// POST /api/auth/status
router.post("/auth/status", async (req, res) => {
  try {
    const { userId } = req.body;

    console.log('authStatus: userId is ', userId);

    if (!userId) {
      return res.status(400).json({ error: "Missing userId" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { otpVerified: true },
    });

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.json({
      otpVerified: user.otpVerified,
    });
  } catch (err) {
    console.error("auth/status error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
