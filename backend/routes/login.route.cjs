const express = require("express");
const { loginUser } = require("../services/login.service.cjs");

const router = express.Router();

router.post("/", async (req, res) => {
  try {
    const user = await loginUser(req.body);
    return res.status(200).json(user);
  } catch (err) {
    if (err.code === "LOCKED") {
      return res.status(423).json({ error: err.message });
    }

    return res.status(401).json({ error: err.message });
  }
});

module.exports = router;
