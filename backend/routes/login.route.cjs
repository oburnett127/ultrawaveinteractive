const express = require("express");
const { loginUser } = require("../services/login.service.cjs");

const router = express.Router();
const OTP_SESSION_TTL_SECONDS = 10 * 60; // 10 minutes

router.post("/", async (req, res) => {
  try {
    const user = await loginUser(req.body);

    return res.status(200).json({
      id: user.id,
      email: user.email,
      otpVerified: false,   // force gate
      otpRequired: true,    // ⭐ tells frontend what to do
    });
  } catch (err) {
    if (err.code === "LOCKED") {
      return res.status(423).json({ error: err.message });
    }

    return res.status(401).json({ error: err.message });
  }
});

module.exports = router;