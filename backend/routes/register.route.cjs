// /routes/register.route.cjs
const express = require("express");
const bcrypt = require("bcrypt");
const prisma = require("../lib/prisma.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const { sanitizeBasicText } = require("../lib/sanitizers.cjs");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const { email: normalizeEmail, SecurityError } = require("../lib/securityInput.cjs");
const router = express.Router();

// ---------------------------------------------
// Helper: Password strength check
// ---------------------------------------------
function validatePassword(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 1000) return false;

  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  return hasLetter && hasNumber && hasSymbol;
}

// ---------------------------------------------
// POST /api/register
// ---------------------------------------------
router.post("/", asyncHandler(async (req, res) => {
  const start = Date.now();

  try {
    const { emailText, password, name, recaptchaToken } = req.body || {};

    // --------------------------------------------------
    // 1) reCAPTCHA v3 verification
    // --------------------------------------------------
    const safeRecaptchaToken =
      typeof recaptchaToken === "string" ? recaptchaToken.trim() : null;

    if (!safeRecaptchaToken) {
      return res.status(400).json({ ok: false, error: "Missing reCAPTCHA token." });
    }

    const recaptcha = await verifyRecaptchaToken(safeRecaptchaToken, "register");

    if (!recaptcha.success) {
      return res.status(400).json({
        ok: false,
        error: "Failed reCAPTCHA verification.",
      });
    }

    // --------------------------------------------------
    // 2) Email sanitization + validation
    // --------------------------------------------------
    const safeEmail = normalizeEmail(emailText);
    if (name !== undefined && (typeof name !== "string" || name.length > 200)) throw new SecurityError("Invalid name.");
    if (!safeEmail) {
      return res.status(400).json({ ok: false, error: "Invalid email format." });
    }

    // --------------------------------------------------
    // 3) Password validation (NOT sanitized)
    // --------------------------------------------------
    if (!validatePassword(password)) {
      return res.status(400).json({
        ok: false,
        error:
          "Password must be at least 8 characters and include a letter, number, and symbol.",
      });
    }

    // --------------------------------------------------
    // 4) Check if user already exists
    // --------------------------------------------------
    const existingUser = await prisma.user.findUnique({
      where: { email: safeEmail },
      select: { id: true },
    });

    if (existingUser) {
      return res.status(409).json({ ok: false, error: "Email is already registered." });
    }

    // --------------------------------------------------
    // 5) Hash password (password must NOT be sanitized)
    // --------------------------------------------------
    const hashedPassword = await bcrypt.hash(password, 12);

    // --------------------------------------------------
    // 6) Create user in database
    // --------------------------------------------------
    const safeName = name ? sanitizeBasicText(String(name)) : null;

    const user = await prisma.user.create({
      data: {
        email: safeEmail,
        name: safeName,
        passwordHash: hashedPassword,
        isAdmin: false,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
      },
    });

    logger.info(
      `[Register] User created (${Date.now() - start}ms)`
    );

    return res.status(201).json({
      ok: true,
      success: true,
      message: "Registration successful.",
      user,
    });
  } catch (err) {
    if (err instanceof SecurityError) return res.status(err.status).json({ ok: false, error: err.message });
    logger.error("Registration unavailable");

    return res.status(500).json({
      ok: false,
      error: "Internal server error.",
      timestamp: new Date().toISOString(),
    });
  }
}));

module.exports = router;
