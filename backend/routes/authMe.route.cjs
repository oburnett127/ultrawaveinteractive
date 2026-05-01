//new version
const express = require("express");
const requireAuth = require("../middleware/requireAuth.cjs");

const router = express.Router();

router.get("/me", requireAuth, async (req, res) => {
  return res.json({
    ok: true,
    user: {
      id: req.auth.userId,
      email: req.auth.email,
      isAdmin: req.auth.isAdmin,
    },
  });
});

module.exports = router;