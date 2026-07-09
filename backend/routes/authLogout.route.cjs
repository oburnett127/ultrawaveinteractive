// /routes/authLogout.route.cjs
const express = require("express");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

router.post("/", asyncHandler(async(req, res) => {
  res.clearCookie("token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "none",
  });

  res.clearCookie("otp_session", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "none",
  });

  return res.json({
    success: true,
  });
}));

module.exports = router;