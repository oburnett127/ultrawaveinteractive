const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma.cjs");

//routes/auth/status.cjs

router.post("/", async (req, res) => {
  try {
    const session = await getServerSession(req, res, authOptions);

    if (!session?.user?.email) {
      return res.status(401).json({ authenticated: false });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { otpVerified: true },
    });

    return res.json({
      authenticated: true,
      otpVerified: user?.otpVerified || false,
    });
  } catch (err) {
    return res.status(500).json({ error: "Auth check failed" });
  }
});

module.exports = router;