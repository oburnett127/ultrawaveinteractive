// backend/routes/updateToken.route.cjs
const express = require("express");
const prisma = require("../lib/prisma.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

router.post("/", asyncHandler(async (req, res) => {
  const { userId } = req.body;

  if (!userId) {
    return res.status(400).json({ error: "Missing userId" });
  }

  try {
    await prisma.user.update({
      where: { id: userId },
      data: { otpVerified: true },
    });

    return res.status(200).json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: "Failed to update token" });
  }
}));

module.exports = router;