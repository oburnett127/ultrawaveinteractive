const express = require("express");
const { getUserFromToken } = require("../guards/requireOtpVerified.cjs");
const { securityHandler: asyncHandler } = require("../lib/securityInput.cjs");

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const decoded = await getUserFromToken(req);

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
  })
);

module.exports = router;