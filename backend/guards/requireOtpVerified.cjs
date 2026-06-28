const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma.cjs");
const logger = require("../lib/logger.cjs");

function getUserFromToken(req) {
  try {
    const token = req.cookies?.token;

    if (!token) {
      return null;
    }

    return jwt.verify(
      token,
      process.env.JWT_SECRET
    );
  } catch (err) {
    return null;
  }
}

async function requireAuth(req, res, next) {
  try {
    const decoded = getUserFromToken(req);

    if (!decoded?.email) {
      return res.status(401).json({
        ok: false,
        error: "Not authenticated.",
      });
    }

    const user = await prisma.user.findUnique({
      where: {
        email: decoded.email,
      },
      select: {
        id: true,
        email: true,
        isAdmin: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return res.status(401).json({
        ok: false,
        error: "User not found.",
      });
    }

    req.auth = {
      userId: user.id,
      email: user.email,
      isAdmin: user.isAdmin,
      isActive: user.isActive,
    };

    return next();
  } catch (err) {
    logger.error(
      "[requireAuth] Middleware error:",
      err.message, err.stack
    );

    return res.status(401).json({
      ok: false,
      error: "Authentication failed.",
    });
  }
};

module.exports = {
  requireAuth,
  getUserFromToken,
};