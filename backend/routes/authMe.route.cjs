const express = require("express");
const { getUserFromToken } = require("../guards/requireOtpVerified.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    console.log("va");

    const decoded = getUserFromToken(req);

    console.log("vb");

    if (!decoded) {
      console.log("chili peppers");

      return res.status(401).json({
        authenticated: false,
      });
    }

    console.log("vc");

    return res.json({
      authenticated: true,
      user: {
        id: decoded.id,
        email: decoded.email,
        isAdmin: decoded.isAdmin,
      },
    });
  })
);

module.exports = router;