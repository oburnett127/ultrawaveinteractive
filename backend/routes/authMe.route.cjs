const express = require("express");
const getUserFromToken = require("../guards/requireOtpVerified.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

router.get("/", asyncHandler(async (req, res) => {
  try {
    const decoded = getUserFromToken(req);

    if (!decoded) {
      return res.status(401).json({
        authenticated: false,
      });
    }

    return res.json({
      authenticated: true,
      user: {
        id: decoded.id,
        email: decoded.email,
        isAdmin: decoded.isAdmin,
      },
    });
  } catch (err) {
    return res.status(401).json({
      authenticated: false,
    });
  }
}));

module.exports = router;