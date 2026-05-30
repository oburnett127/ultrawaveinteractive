// middleware/requireOtpVerified.cjs

const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma.cjs");
const logger = require("../lib/logger.cjs");

function getUserFromToken(req) {
  try {
    // Example cookie name:
    // token=eyJhbGciOi...

    const token = req.cookies?.token;

    if (!token) {
      return null;
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    return decoded;
  } catch (err) {
    logger.warn(
      "[requireOtpVerified] ⚠ Invalid token:",
      err.message
    );

    return null;
  }
}

/**
 * 🔐 Reusable Middleware
 * Requires:
 *  - User authenticated
 *  - OTP verified
 */

module.exports = async function requireOtpVerified(
  req,
  res,
  next
) {
  try {
    // 1) Verify JWT token
    const decoded = getUserFromToken(req);

    if (!decoded || !decoded.email) {
      return res.status(401).json({
        ok: false,
        error: "User not authenticated.",
      });
    }

    // 2) Load user from database
    const user = await prisma.user.findUnique({
      where: {
        email: decoded.email,
      },
      select: {
        id: true,
        email: true,
        otpVerified: true,
        isAdmin: true,
      },
    });

    if (!user) {
      return res.status(401).json({
        ok: false,
        error: "User account not found.",
      });
    }

    // 3) Require OTP verification
    if (user.otpVerified !== true) {
      return res.status(403).json({
        ok: false,
        error: "OTP verification required.",
      });
    }

    // 4) Attach user to request
    req.user = user;

    return next();
  } catch (err) {
    logger.error(
      "[requireOtpVerified] ❌ Middleware Error:",
      err
    );

    return res.status(500).json({
      ok: false,
      error: "OTP verification check failed.",
      message:
        process.env.NODE_ENV === "development"
          ? err.message
          : undefined,
    });
  }
};