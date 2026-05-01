// verifyRecaptchaToken.cjs
const logger = require("./logger.cjs");

// ✔ FIX: fetch for CommonJS Node.js
const fetch = (...args) =>
  import("node-fetch").then(({ default: fetch }) => fetch(...args));

async function verifyRecaptchaToken(token, expectedAction = null) {
  console.log("VERIFY RECAPTCHA FUNCTION CALLED, NOT THE ROUTE");

  if (!token) {
    return { success: false, error: "missing-input-response" };
  }

  const secret = process.env.RECAPTCHA_SECRET_KEY;

  if (!secret) {
    logger.error("Missing RECAPTCHA_SECRET_KEY");
    return { success: false, error: "missing-secret-key" };
  }

  try {
    const params = new URLSearchParams();
    params.append("secret", secret);
    params.append("response", token);

    // ✔ FIX: Send correct headers + stringify body
    const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });

    if (!res.ok) {
      //logger.error(`reCAPTCHA HTTP error: ${res.status}`);
      console.log('recaptcha http error=', `${res.status}`);
      return { success: false, error: "http-failure" };
    }

    const data = await res.json();

    console.log("🔍 RECAPTCHA RESPONSE:", data);
  
    //logger.info("🔍 Google response data:", data);
    console.log('Google response data:', data);


    if (!data.success) {
      logger.error(
        "[verifyRecaptchaToken] ❌ Google rejected token:",
        JSON.stringify(data, null, 2)
      );
      return { success: false, error: data["error-codes"] || "failed" };
    }

    console.log("expectedAction:", expectedAction);
    console.log("data.action:", data.action);

    if (expectedAction && data.action !== expectedAction) {
      logger.error("[verifyRecaptchaToken] ❌ data.action !== expectedAction", " " + data.action + " " + expectedAction);
      console.log("[verifyRecaptchaToken] ❌ data.action !== expectedAction", " " + data.action + " " + expectedAction);
      return { success: false, error: "invalid-action" };
    }

   return {
      success: true,
      score: data.score,
      action: data.action,
      hostname: data.hostname,
    };

  } catch (err) {
    //logger.error("Error verifying reCAPTCHA:", err);
    return { success: false, error: "verify-failed" };
  }
}

module.exports = verifyRecaptchaToken;