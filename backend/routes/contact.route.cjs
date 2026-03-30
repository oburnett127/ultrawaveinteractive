const express = require("express");
const validator = require("validator");
const rateLimit = require("express-rate-limit");
const sendContactEmail = require("../lib/sendContactEmail.cjs");
const { sanitizeBasicText } = require("../lib/sanitizers.cjs");
const { sanitizeContactMessage } = require("../lib/sanitizers.cjs");
const verifyV3 = require("../lib/recaptcha/verifyV3.cjs");
const logger = require("../lib/logger.cjs");

const router = express.Router();

//DON'T FORGET TO ADD THE CONTACTLIMITER AS MIDDLEWARE IN THE ROUTER.POST('/CONTACT"...) LINE <================

// --- Rate limit to prevent spam and abuse (10 messages per hour per IP) ---
// const contactLimiter = rateLimit({
//   windowMs: 60 * 60 * 1000,
//   max: 10,
//   message: { error: "Too many contact attempts. Please try again later." },
//   standardHeaders: true,
//   legacyHeaders: false,
// });

// --- Middleware to safely parse JSON (limit payload size) ---
router.use(express.json({ limit: "100kb" })); // 100KB is more than enough for contact forms

// --- POST /api/contact ---
router.post("/", async (req, res) => {
  const startTime = Date.now();
  try {
    const { name, email, phone, message, recaptchaToken } = req.body || {};

    // --- 1️⃣ Basic validation ---
    if (!email || !message) {
      return res.status(400).json({ error: "Email and message are required." });
    }
    if (!validator.isEmail(email)) {
      return res.status(400).json({ error: "Invalid email format." });
    }

    const nameSanitized = sanitizeBasicText(name);
    const emailSanitized = sanitizeBasicText(email);
    const contactMessageSanitized = sanitizeContactMessage(message);

    const fromEmail = validator.normalizeEmail(emailSanitized);
    const fromName = nameSanitized ? validator.escape(nameSanitized.trim()) : "Anonymous";
    const fromPhone =
      phone ? validator.escape(phone.trim()) : "Not provided";

    if (contactMessageSanitized.length < 5) {
      return res.status(400).json({ error: "Message is too short." });
    }
    if (contactMessageSanitized.length > 5000) {
      return res.status(400).json({ error: "Message exceeds maximum length (5000 chars)." });
    }

    // --- 3️⃣ Verify reCAPTCHA ---
    if (!recaptchaToken) {
      return res.status(400).json({ error: "Missing reCAPTCHA token." });
    }

    let recaptchaResult;
    try {
      recaptchaResult = await verifyV3(recaptchaToken);
    } catch (recaptchaErr) {
      logger.error("[ContactRoute] ❌ reCAPTCHA API error:", recaptchaErr);
      return res.status(503).json({
        error: "Verification service unavailable. Please try again later.",
      });
    }

    // logger.info("[ContactRoute] reCAPTCHA:", {
    //   score: recaptchaResult.score,
    //   action: recaptchaResult.action,
    //   hostname: recaptchaResult.hostname,
    // });

    if (!recaptchaResult?.success) {
      //logger.warn("[ContactRoute] ⚠️ reCAPTCHA verification failed:", recaptchaResult);
      return res.status(403).json({ error: "Failed reCAPTCHA verification." });
    }

    // Optional: reCAPTCHA score threshold
    if (typeof recaptchaResult.score === "number" && recaptchaResult.score < 0.2) {
      //logger.warn(`[ContactRoute] Low score: ${recaptchaResult.score}`);
      return res.status(403).json({ error: "Suspicious activity detected. Please try again later." });
    }

    if (recaptchaResult.action !== "contact_form") {
      return res.status(403).json({ error: "Invalid reCAPTCHA action" });
    }

    // --- 4️⃣ Attempt to send email ---
    try {
      await sendContactEmail({
        fromEmail,
        name: fromName,
        phone: fromPhone,
        message: contactMessageSanitized,
      });
    } catch (emailErr) {
      logger.error("[ContactRoute] ❌ Email send failure:", emailErr);
      // Still respond with 200 to avoid spam retries from bots
      return res.status(200).json({
        ok: false,
        warning: "Message could not be delivered, but was received.",
      });
    }

    const duration = Date.now() - startTime;
    //logger.info(
    //  `[ContactRoute] ✅ Message from '${fromEmail}' processed in ${duration}ms.`
    //);

    return res.status(200).json({
      ok: true,
      message: "Your message was sent successfully!",
    });
  } catch (err) {
    logger.error("[ContactRoute] ❌ Unexpected error:", err);

    return res.status(500).json({
      error: "Internal server error.",
      message: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
});

module.exports = router;