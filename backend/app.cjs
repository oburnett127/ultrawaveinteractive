// backend/app.cjs
const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const { getRedis } = require("./lib/redis.cjs");
const { createLimiters } = require("./utils/limiters.cjs");
const { makeAiCostLimiter } = require("./middleware/aiCostLimiter.cjs");
const { slidingWindowLimit } = require("./lib/slidingLimiter.cjs");

const {
  createRedisClient,
  limiterFactory,
} = require("./lib/redisClient.cjs");

// Routes
const squareWebhookRoute = require("./routes/squareWebhook.route.cjs");
const registerRoute = require("./routes/register.route.cjs");
const paymentRoute = require("./routes/payment.route.cjs");
const contactRoute = require("./routes/contact.route.cjs");
const salesbotRoute = require("./routes/salesbot.route.cjs");
const leadsRoute = require("./routes/leads.route.cjs");
const blogCreateRoute = require("./routes/blogCreate.route.cjs");
const listRoute = require("./routes/list.route.cjs");
const blogRoute = require("./routes/blog.route.cjs");
const changePasswordRoute = require("./routes/changePassword.route.cjs");
const updateTokenRoute = require("./routes/updateToken.route.cjs");
const loginRoute = require("./routes/login.route.cjs");
const authStatusRoute = require("./routes/authStatus.route.cjs");
const otpSendRoute = require("./routes/otpSend.route.cjs");
const otpVerifyRoute = require("./routes/otpVerify.route.cjs");
const otpStartRoute = require("./routes/otpStart.route.cjs");
const salesbotInitRoute = require("./routes/salesbotInit.route.cjs");

const app = express();
const isProd = process.env.NODE_ENV === "production";

// --------------------------------------------------
// Trust proxy (Cloudflare / Northflank)
// --------------------------------------------------
// 1 means:
// Trust the first proxy in front of me.
// In your case:
// Cloudflare is the first proxy
// Northflank internal networking sits behind that
// So this tells Express:
// Only trust the first proxy hop, not arbitrary client-supplied headers.
// This prevents attackers from spoofing X-Forwarded-For.
// Do not set to true
app.set("trust proxy", 1);

// --------------------------------------------------
// Real client IP (MUST be early — before rate limiting)
// --------------------------------------------------
app.use((req, res, next) => {
  // Cloudflare first, then generic proxy header, then Express fallback
  req.realIp =
    req.headers["cf-connecting-ip"] ||
    (req.headers["x-forwarded-for"]
      ? String(req.headers["x-forwarded-for"]).split(",")[0].trim()
      : null) ||
    req.ip;

  next();
});

// --------------------------------------------------
// CORS (must be EARLY)
// --------------------------------------------------
const allowedOrigins = [
  "https://ultrawaveinteractive.com",
  "http://localhost:3000",
];

const corsOptions = {
  origin: (origin, callback) => {
    // allow server-to-server / curl / health checks
    if (!origin) return callback(null, true);

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(null, false);
  },

  credentials: true,

  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],

  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
    "x-salesbot-session",
    "X-Salesbot-Token",
  ],

  exposedHeaders: [
    "X-RateLimit-Source",
    "X-RateLimit-IP",
    "X-RateLimit-Name",
  ],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

// Force OPTIONS OK (belt & suspenders)
// IMPORTANT: must not send body / must return quickly.
app.use((req, res, next) => {
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

// --------------------------------------------------
// Early middleware
// --------------------------------------------------
require("./lib/cloudflareNormalize.cjs")(app);
require("./lib/cookies.cjs")(app);
require("./lib/cspNonce.cjs")(app);
require("./lib/csp.cjs")(app);

let limitersPromise = null;

async function getLimiters() {
  if (limitersPromise) return limitersPromise;

  limitersPromise = (async () => {
    const redis = await getRedis();

    return {
        register: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:register",
        points: 10,
        duration: 3600,        // 10 registrations per hour
        blockDuration: 3600,   // block 1 hour if abused
      }),

      salesbot: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:salesbot",
        points: 20,
        duration: 60,
        blockDuration: 60,
      }),

      salesbotInit: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:salesbot-init",
        points: 5,
        duration: 60,
        blockDuration: 120,
      }),

      leads: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:leads",
        points: 5,
        duration: 3600,        // 5 lead submissions per hour
        blockDuration: 3600,
      }),

      blogCreate: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:blog-create",
        points: 20,
        duration: 3600,        // admin action
        blockDuration: 3600,
      }),

      changePassword: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:change-password",
        points: 5,
        duration: 900,         // 5 attempts per 15 min
        blockDuration: 900,
      }),

      updateToken: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:update-token",
        points: 20,
        duration: 600,         // token refresh
        blockDuration: 300,
      }),

      contact: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:contact",
        points: 5,
        duration: 600,         // 5 contact submissions per 10 min
        blockDuration: 900,
      }),

      payment: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:payment",
        points: 10,
        duration: 60,          // prevent payment API abuse
        blockDuration: 120,
      }),

      blog: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:blog",
        points: 120,
        duration: 60,          // blog reading traffic
        blockDuration: 30,
      }),

      list: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:list",
        points: 120,
        duration: 60,          // pagination / listing
        blockDuration: 30,
      }),

      login: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:login",
        points: 10,
        duration: 300,         // 10 attempts per 5 minutes
        blockDuration: 900,
      }),

      authStatus: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:auth-status",
        points: 120,
        duration: 60,          // session polling
        blockDuration: 30,
      }),

      otpSend: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:otp-send",
        points: 5,
        duration: 300,         // 5 OTP emails per 5 min
        blockDuration: 600,
      }),

      otpVerify: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:otp-verify",
        points: 10,
        duration: 300,         // 10 verify attempts per 5 min
        blockDuration: 600,
      }),

      otpStart: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:otp-start",
        points: 5,
        duration: 300,         // start OTP flow
        blockDuration: 600,
      }),
    };
  })();

  return limitersPromise;
}

// --------------------------------------------------
// Health & readiness
// --------------------------------------------------
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

app.get("/ready", async (req, res) => {
  try {
    if (global.__SHUTTING_DOWN__) {
      return res.status(503).json({ status: "shutting_down" });
    }

    const redis = await getRedis();

    if (!redis.isOpen) {
      return res.status(503).json({ status: "redis_not_ready" });
    }

    res.status(200).json({ status: "ready" });
  } catch (err) {
    res.status(503).json({ status: "redis_error" });
  }
});

// --------------------------------------------------
// Square webhook — RAW BODY ONLY
// --------------------------------------------------
app.use(
  "/api/square/webhook",
  bodyParser.raw({ type: "*/*" }),
  squareWebhookRoute
);

// --------------------------------------------------
// JSON parsing (API only)
// --------------------------------------------------
app.use("/api", bodyParser.json({ limit: "1mb" }));
app.use("/api", bodyParser.urlencoded({ extended: true, limit: "1mb" }));

// --------------------------------------------------
// Redis readiness gate
// --------------------------------------------------
const waitForRedis = async (req, res, next) => {
  try {
    const redis = await getRedis();

    if (!redis.isOpen) {
      return res.status(503).json({ error: "Redis not ready" });
    }

    next();
  } catch (err) {
    console.error("[Redis] not ready:", err);
    res.status(503).json({ error: "Redis unavailable" });
  }
};

function getSalesbotSession(req) {
  const id = req.headers["x-salesbot-session"];

  if (!id || typeof id !== "string") {
    return null;
  }

  return id;
}

function getSalesbotSessionId(req) {
  const v = req.headers["x-salesbot-session"];
  if (!v) return null;

  const s = String(v).trim();

  // Basic sanity limits (prevents huge header abuse)
  if (s.length < 8 || s.length > 128) return null;

  // Optional: allow only safe characters (uuid/base64url-ish)
  // If you don’t want this restriction, delete this block.
  if (!/^[a-zA-Z0-9._-]+$/.test(s)) return null;

  return s;
}

// --------------------------------------------------
// Rate limiting helpers (Redis-backed)
// --------------------------------------------------
const rateLimit = (limiterName) =>
  !isProd
    ? (req, res, next) => next()
    : async (req, res, next) => {
        try {
          const limiters = await getLimiters();
          const limiter = limiters[limiterName];

          if (!limiter) {
            console.error(`[RateLimit] Unknown limiter: ${limiterName}`);
            return next();
          }

          const ip = req.realIp || req.ip;

          // ✅ Preserve your original keying (limiterName:ip)
          // but for salesbot we prefer a conversation/session key.
          let key = `${limiterName}:${ip}`;

          // Improve login + OTP security using email + IP
          if (
            (limiterName === "login" ||
            limiterName === "otpSend" ||
            limiterName === "otpVerify" ||
            limiterName === "otpStart") &&
            typeof req.body?.email === "string"
          ) {
            const email = req.body.email.trim().toLowerCase();
            key = `${limiterName}:${ip}:${email}`;
          }

          if (limiterName === "salesbot") {
            const sessionId = getSalesbotSessionId(req);

            if (!sessionId && limiterName === "salesbot") {
              return res.status(400).json({ error: "Missing session header" });
            }

            if (sessionId) {
              // Session-based token bucket key (recommended)
              // Option A (pure session):
              // key = `salesbot:${sessionId}`;

              // ✅ Option B (stronger): session + IP prevents bypass via new session IDs
              key = `salesbot:${ip}:${sessionId}`;
            } else {
              // No session id provided → fallback to original IP key
              key = `salesbot:${ip}`;
            }
          }

          // --------------------------------------------------
          // Account-level protection against rotating IP attacks
          // --------------------------------------------------
          if (
            (limiterName === "login" ||
            limiterName === "otpSend" ||
            limiterName === "otpVerify" ||
            limiterName === "otpStart") &&
            typeof req.body?.email === "string"
          ) {
            const email = req.body.email.trim().toLowerCase();

            const accountKey = `acct:${limiterName}:${email}`;

            // very small limiter just for account protection
            const accountLimiter = limiters.account || limiter;

            await accountLimiter.consume(accountKey);
          }

          const result = await limiter.consume(key);

          // Helpful headers for debugging and monitoring
          res.setHeader("RateLimit-Limit", limiter.points);
          res.setHeader("RateLimit-Remaining", result.remainingPoints);
          res.setHeader("RateLimit-Reset", Math.ceil(result.msBeforeNext / 1000));

          // Optional debug headers you already expose in CORS
          res.setHeader("X-RateLimit-Name", limiterName);
          res.setHeader("X-RateLimit-IP", ip);
          res.setHeader(
            "X-RateLimit-Source",
            limiterName === "salesbot" && getSalesbotSessionId(req) ? "session+ip" : "ip"
          );

          return next();
        } catch (err) {
          // Legitimate rate limit exceeded
          if (typeof err?.msBeforeNext === "number") {
            res.setHeader("Retry-After", Math.ceil(err.msBeforeNext / 1000));

            return res.status(429).json({
              error: "Too many requests. Please try again shortly.",
            });
          }

          // Redis failure or unexpected error
          console.error(`[RateLimit:${limiterName}] fail-open`, err);

          // Fail open so legitimate users aren't blocked
          return next();
        }
      };

async function slidingLoginLimiter(req, res, next) {

  const redis = await getRedis();

  const ip = req.realIp || req.ip;
  const email = req.body?.email?.trim()?.toLowerCase() || "unknown";

  const key = `login:${email}:${ip}`;

  const result = await slidingWindowLimit({
    redis,
    key,
    limit: 10,
    windowSeconds: 300
  });

  if (!result.allowed) {
    return res.status(429).json({
      error: "Too many login attempts"
    });
  }

  next();
}

async function slidingOtpSendLimiter(req, res, next) {

  const redis = await getRedis();

  const ip = req.realIp || req.ip;
  const email = req.body?.email?.trim()?.toLowerCase() || "unknown";

  const key = `otpSend:${email}:${ip}`;

  const result = await slidingWindowLimit({
    redis,
    key,
    limit: 5,
    windowSeconds: 300
  });

  if (!result.allowed) {
    return res.status(429).json({
      error: "Too many OTP requests"
    });
  }

  next();
}

async function slidingOtpVerifyLimiter(req, res, next) {

  const redis = await getRedis();

  const ip = req.realIp || req.ip;
  const email = req.body?.email?.trim()?.toLowerCase() || "unknown";

  const key = `otpVerify:${email}:${ip}`;

  const result = await slidingWindowLimit({
    redis,
    key,
    limit: 10,
    windowSeconds: 300
  });

  if (!result.allowed) {
    return res.status(429).json({
      error: "Too many verification attempts"
    });
  }

  next();
}

async function slidingRegisterLimiter(req, res, next) {

  const redis = await getRedis();

  const ip = req.realIp || req.ip;

  const key = `register:${ip}`;

  const result = await slidingWindowLimit({
    redis,
    key,
    limit: 5,
    windowSeconds: 3600
  });

  if (!result.allowed) {
    return res.status(429).json({
      error: "Too many registration attempts"
    });
  }

  next();
}

async function slidingPaymentLimiter(req, res, next) {

  const redis = await getRedis();

  const ip = req.realIp || req.ip;

  const key = `payment:${ip}`;

  const result = await slidingWindowLimit({
    redis,
    key,
    limit: 10,
    windowSeconds: 60
  });

  if (!result.allowed) {
    return res.status(429).json({
      error: "Too many payment attempts"
    });
  }

  next();
}

const aiCostLimiter = makeAiCostLimiter({ getRedis, isProd });

// --------------------------------------------------
// 🚏 Routes (scoped + safe)
// --------------------------------------------------
app.use("/api", waitForRedis);

app.use("/api/register", slidingRegisterLimiter, registerRoute);
app.use("/api/salesbot/init", rateLimit("salesbotInit"), salesbotInitRoute); //must be before salesbot route
app.use("/api/salesbot", aiCostLimiter, rateLimit("salesbot"), salesbotRoute);
app.use("/api/leads", rateLimit("leads"), leadsRoute);
app.use("/api/blog/create", rateLimit("blog-create"), blogCreateRoute);
app.use("/api/change-password", rateLimit("change-password"), changePasswordRoute);
app.use("/api/update-token", rateLimit("update-token"), updateTokenRoute);
app.use("/api/contact", rateLimit("contact"), contactRoute);
app.use("/api/payment", slidingPaymentLimiter, paymentRoute);
app.use("/api/blog", rateLimit("blog"), blogRoute);
app.use("/api/list", rateLimit("list"), listRoute);
app.use("/api/login", slidingLoginLimiter, loginRoute);
app.use("/api/auth/status", rateLimit("auth-status"), authStatusRoute);
app.use("/api/otp/send", slidingOtpSendLimiter, otpSendRoute);
app.use("/api/otp/verify", slidingOtpVerifyLimiter, otpVerifyRoute);
app.use("/api/otp/start", rateLimit("otp-start"), otpStartRoute);

module.exports = app;