// /routes/register.route.cjs
const express = require("express");
const { hashPassword } = require("../lib/passwords.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { issueRegistration } = require("../lib/pendingRegistration.cjs");
const { sendRegistrationEmail } = require("../lib/sendRegistrationEmail.cjs");
const { setRegistrationCookie } = require("../lib/authCookies.cjs");
const verifyRecaptchaToken = require("../lib/verifyRecaptchaToken.cjs");
const { sanitizeBasicText } = require("../lib/sanitizers.cjs");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const { email: normalizeEmail, SecurityError } = require("../lib/securityInput.cjs");
const router = express.Router();

const { validatePassword, PASSWORD_MESSAGE } = require('../lib/passwordPolicy.cjs');

// ---------------------------------------------
// POST /api/register
// ---------------------------------------------
router.post("/", asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");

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
          PASSWORD_MESSAGE,
      });
    }

    // No account lookup or creation before mailbox proof, for either address class.
    const passwordHash = await hashPassword(password);
    const pending = await issueRegistration(await getRedis(), {
      email: safeEmail, name: name ? sanitizeBasicText(name) : null, passwordHash,
    });
    try {
      const delivery = await sendRegistrationEmail(safeEmail, pending.code);
      if (delivery?.error || !delivery?.data?.id) throw new Error('Delivery unconfirmed');
    } catch {
      // Same public flow even for rejected or uncertain delivery. If the message
      // did arrive, proof remains usable until its original Redis expiry.
      logger.error('Registration delivery unavailable', { category: 'registration_delivery' });
    }
    setRegistrationCookie(res, pending.id);
    return res.status(202).json({
      ok: true,
      message: "Request accepted. If email delivery succeeds, enter the registration code sent to this address. No account is created until verification.",
    });
  } catch (err) {
    if (err instanceof SecurityError) return res.status(err.status).json({ ok: false, error: err.message });
    logger.error("Registration unavailable");

    return res.status(503).json({
      ok: false,
      error: "Registration temporarily unavailable.",
    });
  }
}));

module.exports = router;
