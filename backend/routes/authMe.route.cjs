//new version
const express = require("express");
const requireAuth = require("../middleware/requireAuth.cjs");

const router = express.Router();

router.get("/me", requireAuth, async (req, res) => {

  console.log("ROUTE:", req.method, req.originalUrl);
  console.log("RAW COOKIE HEADER:", req.headers.cookie);
  console.log("PARSED COOKIES:", req.cookies);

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