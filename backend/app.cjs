// backend/app.cjs
const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");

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
const otpRoute = require("./routes/otp.route.cjs");
const updateTokenRoute = require("./routes/updateToken.route.cjs");

const app = express();
const isProd = process.env.NODE_ENV === "production";

// --------------------------------------------------
// Trust proxy (Cloudflare / Northflank)
// --------------------------------------------------
app.set("trust proxy", true);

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
const corsOptions = {
  origin: (origin, callback) => {
    // Allow server-to-server, health checks, cron, etc.
    if (!origin) return callback(null, true);

    // Allow your frontend
    if (origin === "https://ultrawaveinteractive.com") {
      return callback(null, true);
    }

    // Deny silently (do NOT throw)
    return callback(null, false);
  },

  credentials: true,

  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],

  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],

  // Helps avoid caching weirdness for CORS responses
  exposedHeaders: ["X-RateLimit-Source", "X-RateLimit-IP", "X-RateLimit-Name"],
};

app.use(cors(corsOptions));

// Handle preflight (OPTIONS)
// This must happen BEFORE any other middleware that might reject OPTIONS.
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

// --------------------------------------------------
// Redis (shared, async init)
// --------------------------------------------------
let redis;

(async () => {
  try {
    redis = await createRedisClient();
    console.log("✅ Redis connected");
  } catch (err) {
    console.error("❌ Redis connection failed:", err);
  }
})();

let limiters;

function getLimiters() {
  if (!redis || !redis.isOpen) {
    throw new Error("Redis not ready for limiters");
  }

  if (!limiters) {
    limiters = {
      register: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:register",
        points: 5,
        duration: 3600,
        blockDuration: 1800,
      }),
      otp: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:otp",
        points: 5,
        duration: 300,
        blockDuration: 900,
      }),
      updateToken: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:update-token",
        points: 5,
        duration: 600,
      }),
      salesbot: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:salesbot",
        points: 50,
        duration: 3600,
      }),
      leads: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:leads",
        points: 10,
        duration: 3600,
      }),
      blogCreate: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:blog-create",
        points: 10,
        duration: 3600,
      }),
      changePassword: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:change-password",
        points: 3,
        duration: 900,
        blockDuration: 1800,
      }),
    };
  }

  return limiters;
}

// --------------------------------------------------
// Health & readiness
// --------------------------------------------------
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

app.get("/ready", (req, res) => {
  if (global.__SHUTTING_DOWN__) {
    return res.status(503).json({ status: "shutting_down" });
  }
  if (!redis || !redis.isOpen) {
    return res.status(503).json({ status: "redis_not_ready" });
  }
  res.status(200).json({ status: "ready" });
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
const waitForRedis = (req, res, next) => {
  if (!redis || !redis.isOpen) {
    return res.status(503).json({ error: "Redis not ready" });
  }
  next();
};

// --------------------------------------------------
// Rate limiting helpers (Redis-backed)
// --------------------------------------------------
const rateLimit = (limiterName) =>
  !isProd
    ? (req, res, next) => next()
    : async (req, res, next) => {
        try {
          const limiter = getLimiters()[limiterName];

          // Use req.realIp (normalized earlier)
          const ip = req.realIp || req.ip;

          await limiter.consume(ip);

          next();
        } catch (err) {
          // DEBUG headers so you can confirm it’s THIS limiter
          res.setHeader("X-RateLimit-Source", "redis");
          res.setHeader("X-RateLimit-Name", limiterName);
          res.setHeader("X-RateLimit-IP", String(req.realIp || req.ip));

          return res.status(429).json({ error: "Too many requests" });
        }
      };

// --------------------------------------------------
// 🚏 Routes (scoped + safe)
// --------------------------------------------------
app.use("/api", waitForRedis);

// NOTE: You currently mount these WITHOUT /api prefix.
// That’s fine as long as your frontend uses `${API_BASE}/register` etc.
// (If you want everything under /api, I can give that cleaned version too.)

app.use("/register", rateLimit("register"), registerRoute);
app.use("/salesbot", rateLimit("salesbot"), salesbotRoute);
app.use("/leads", rateLimit("leads"), leadsRoute);
app.use("/blog/create", rateLimit("blogCreate"), blogCreateRoute);
app.use("/change-password", rateLimit("changePassword"), changePasswordRoute);
app.use("/update-token", rateLimit("updateToken"), updateTokenRoute);

// Routes WITHOUT rate limiting
app.use("/contact", contactRoute);
app.use("/payment", paymentRoute);
app.use("/blog", blogRoute);
app.use("/list", listRoute);
app.use("/otp", rateLimit("otp"), otpRoute);

module.exports = app;
