// backend/app.cjs
const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const { getRedis } = require("./lib/redis.cjs");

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
        points: 20,
        duration: 3600,
        blockDuration: 600,
      }),

      otp: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:otp",
        points: 10,
        duration: 60,
        blockDuration: 300,
      }),

      updateToken: limiterFactory({
        redisClient: redis,
        keyPrefix: "rl:update-token",
        points: 10,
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
        points: 6,
        duration: 900,
        blockDuration: 900,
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

          await limiter.consume(req.realIp || req.ip);
          next();
        } catch {
          res.status(429).json({ error: "Too many requests" });
        }
      };

// --------------------------------------------------
// 🚏 Routes (scoped + safe)
// --------------------------------------------------
app.use("/api", waitForRedis);

app.use("/api/register", rateLimit("register"), registerRoute);
app.use("/api/salesbot", rateLimit("salesbot"), salesbotRoute);
app.use("/api/leads", rateLimit("leads"), leadsRoute);
app.use("/api/blog/create", rateLimit("blogCreate"), blogCreateRoute);
app.use("/api/change-password", rateLimit("changePassword"), changePasswordRoute);
app.use("/api/update-token", rateLimit("updateToken"), updateTokenRoute);

// Routes WITHOUT any rate limiting at all
app.use("/api/contact", contactRoute);
app.use("/api/payment", paymentRoute);
app.use("/api/blog", blogRoute);
app.use("/api/list", listRoute);
app.use("/api/login", loginRoute);
app.use("/api", authStatusRoute);
app.use("/api/otp/send", otpSendRoute);
app.use("/api/otp/verify", otpVerifyRoute);
app.use("/api/otp/start", otpStartRoute);

module.exports = app;
