// const express = require("express");
// const { getRedis } = require("../lib/redis.cjs");
// const router = express.Router();
// const logger = require("../lib/logger.cjs");

// // --- Utility: consistent JSON response ---
// function respond(res, status, body) {
//   res.status(status).json(body);
// }

// function getRealIp(req) {
//   return (
//     req.headers["cf-connecting-ip"] ||
//     (req.headers["x-forwarded-for"]
//       ? String(req.headers["x-forwarded-for"]).split(",")[0].trim()
//       : null) ||
//     req.realIp ||
//     req.ip ||
//     "unknown"
//   );
// }

// async function incrementRate(ip) {
//   try {
//     const redis = await getRedis();
//     const rateKey = `rate:recaptcha:${ip}`;

//     const attempts = await redis.incr(rateKey);

//     // ensure key always has TTL
//     const ttl = await redis.ttl(rateKey);
//     if (ttl === -1) {
//       await redis.expire(rateKey, 60);
//     }

//     return { ok: true, attempts };
//   } catch (err) {
//     logger.error(
//       "[verify-recaptcha] ⚠️ Redis unavailable, skipping rate limit:",
//       err.message
//     );
//     return { ok: false, attempts: 0 };
//   }
// }

// // --- Main Route ---
// router.post("/verify-recaptcha", async (req, res) => {

// //console.log("VERIFY RECAPTCHA ROUTE CALLED");
  
//   const start = Date.now();

//   try {
//     const { recaptchaToken } = req.body || {};
    
//     //console.log('verifyRecaptcha route, recaptchaToken=', recaptchaToken);
    
//     if (!recaptchaToken) {
//       return respond(res, 400, { ok: false, error: "Token missing." });
//     }

//     //console.log('verifyRecaptcha route, recaptchaToken is not null');

//     // --- Rate limit by IP ---
//     const ip = getRealIp(req);
//     const { ok: redisOk, attempts } = await incrementRate(ip);

//     if (redisOk && attempts > 10) {
//       logger.warn(`[verify-recaptcha] 🚫 Too many attempts from IP: ${ip}`);
//       return respond(res, 429, {
//         ok: false,
//         error: "Too many reCAPTCHA verification attempts. Please wait a minute and try again.",
//       });
//     }

//     // --- Verify token with Google ---
//     const data = await verifyV3(recaptchaToken);

//     //console.log("verifyRecaptcha route, data.score=", data.score);


//     if(process.env.NODE_ENV === 'production') {
//       if (data.success && (data.score ?? 0) >= 0.5) {
//         //logger.info(`[verify-recaptcha] ✅ Success for ${ip} (${Date.now() - start}ms)`);
//         return respond(res, 200, {
//           ok: true,
//           message: "reCAPTCHA verification successful.",
//           latencyMs: Date.now() - start,
//           ...(process.env.NODE_ENV !== "production" ? { debug: data } : {}),
//         });
//       }
//     }

//     logger.warn(`[verify-recaptcha] ❌ Failed for ${ip}:`, data["error-codes"]);
//     return respond(res, 400, {
//       ok: false,
//       error: "reCAPTCHA verification failed.",
//       details: data["error-codes"],
//     });
//   } catch (err) {
//     logger.error("[verify-recaptcha] ❌ Unhandled error:", err);
//     return respond(res, 500, {
//       ok: false,
//       error: "Internal server error.",
//       message:
//         process.env.NODE_ENV === "development" ? err.message : undefined,
//     });
//   }
// });

// module.exports = router;