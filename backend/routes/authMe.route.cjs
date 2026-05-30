//new version
const express = require("express");
const requireAuth = require("../middleware/requireAuth.cjs");
const jwt = require("jsonwebtoken");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const token = req.cookies?.token;

    if (!token) {
      return res.status(401).json({
        authenticated: false,
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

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
});

module.exports = router;