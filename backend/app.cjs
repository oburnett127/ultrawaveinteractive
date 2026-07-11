// backend/app.cjs
const express = require("express");
const cookieParser = require("cookie-parser");
const bodyParser = require("body-parser");
const cors = require("cors");
const { getRedis } = require("./lib/redis.cjs");
const { makeAiCostLimiter } = require("./middleware/aiCostLimiter.cjs");
const { slidingWindowLimit } = require("./lib/slidingLimiter.cjs");
const logger = require("./lib/logger.cjs");
const { limiterFactory } = require("./lib/redisClient.cjs");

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
const blogGetByIdRoute = require("./routes/blogGetById.route..cjs");
const changePasswordRoute = require("./routes/changePassword.route.cjs");
const authStatusRoute = require("./routes/authStatus.route.cjs");
const otpSendRoute = require("./routes/otpSend.route.cjs");
const otpStartRoute = require("./routes/otpStart.route.cjs");
const salesbotInitRoute = require("./routes/salesbotInit.route.cjs");
const authLoginRoute = require("./routes/authLogin.route.cjs");
const authVerifyOtpRoute = require("./routes/authVerifyOtp.route.cjs");
const authLogoutRoute = require("./routes/authLogout.route.cjs");
const authMeRoute = require("./routes/authMe.route.cjs");
const otpResendRoute = require("./routes/resendOtp.route.cjs");
const otpInitRoute = require("./routes/otpInit.route.cjs");
const forgotPasswordRoute = require("./routes/forgotPassword.route.cjs");
const resetPasswordRoute = require("./routes/resetPassword.route.cjs");
const blogAdminRoute = require("./routes/blogAdmin.route.cjs");
const sitemapRoute = require("./routes/sitemap.route.cjs");
const slowRequestLogger = require("./middleware/slowRequestLogger.cjs");

const app = express();
const isProd = process.env.NODE_ENV === "production";

// --------------------------------------------------
// Trust proxy (Cloudflare / Northflank)
// --------------------------------------------------
// 1 means, trust the first proxy in front of me.
// In your case: Cloudflare is the first proxy. Only trust the first proxy hop, not arbitrary client-supplied headers. 
// This prevents attackers from spoofing X-Forwarded-For. Do not set to true
app.set("trust proxy", 1);

// --------------------------------------------------
// CORS (must be EARLY)
// --------------------------------------------------
const allowedOrigins = [
  "http://localhost:3000",
  "https://ultrawaveinteractive.com",
  "https://www.ultrawaveinteractive.com",
];

app.use(cors({
  origin(origin, callback) {
    // Allow server-to-server requests or tools like Postman
    if (!origin) {
      return callback(null, true);
    }

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error("Not allowed by CORS"));
  },

  credentials: true,

  methods: [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "OPTIONS",
  ],

  allowedHeaders: [
    "Content-Type",
    "X-Salesbot-Session",
    "X-Salesbot-Token",
  ],
}));

app.use(
  "/api/webhooks/square",
  express.raw({ type: "application/json" }),
  squareWebhookRoute
);

app.use(cookieParser());
app.use(express.json());

// --------------------------------------------------
// Early middleware (ENABLED)
// --------------------------------------------------
require("./lib/cloudflareNormalize.cjs")(app);
require("./lib/csp.cjs")(app);

// --------------------------------------------------
// Helpers
// --------------------------------------------------
const getClientIp = (req) =>
  req.headers["cf-connecting-ip"] || req.realIp || req.ip || "unknown";

const withRedis = async (req) => {
  if (!req.redis) {
    req.redis = await getRedis();
  }
  return req.redis;
};

const jitterTTL = (seconds) =>
  seconds + Math.floor(Math.random() * 5); // small jitter

// --------------------------------------------------
// Sliding limiter (optimized + pipelined)
// --------------------------------------------------
function createSlidingLimiter({ prefix, limit, windowSeconds, keyType, failClosed = false }) {
  return async function (req, res, next) {
    try {
      const redis = await withRedis(req);
      const ip = getClientIp(req);
      const sessionId = req.cookies?.otp_session;
      const email = req.body?.email?.toLowerCase();

      let key;

      switch (keyType) {
        case "session":
          key = sessionId
            ? `${prefix}:session:${sessionId}`
            : `${prefix}:ip:${ip}`;
          break;
        case "email":
          key = `${prefix}:${ip}:${email || "unknown"}`;
          break;
        default:
          key = `${prefix}:${ip}`;
      }

      const now = Date.now();
      const windowStart = now - windowSeconds * 1000;

      const multi = redis.multi();
      multi.zRemRangeByScore(key, 0, windowStart);
      multi.zCard(key);

      const [, count] = await multi.exec();

      if (count >= limit) {
        return res.status(429).json({
          error: "rate_limit_exceeded",
          message: "Too many requests. Please try again later.",
        });
      }

      const multi2 = redis.multi();

      multi2.zAdd(key, [
        {
          score: now,
          value: `${now}-${Math.random()}`
        }
      ]);

      multi2.expire(key, jitterTTL(windowSeconds));

      await multi2.exec();

      next();
    } catch (err) {
      logger.error("Limiter error", {
        error: err.message,
        stack: err.stack,
      });

      if (failClosed) {
        return res.status(503).json({
          error: "limiter_unavailable",
          message: "Please try again in a moment.",
        });
      }

      return next();
    }
  };
}

// --------------------------------------------------
// Limiters (config-driven)
// --------------------------------------------------
const LIMIT_CONFIG = {
  login: { prefix: "rl:login", limit: 5, window: 300, keyType: "email" },
  logout: { prefix: "rl:logout", limit: 20, window: 60 },
  authMe: { prefix: "rl:authMe", limit: 60, window: 60 },

  otpInit: { prefix: "rl:otpInit", limit: 10, window: 300 },
  otpSend: { prefix: "rl:otpSend", limit: 5, window: 300, keyType: "session" },
  otpVerify: { prefix: "rl:otpVerify", limit: 6, window: 300, keyType: "session" },

  contact: { prefix: "rl:contact", limit: 5, window: 600 },
  leads: { prefix: "rl:leads", limit: 5, window: 3600 },

  salesbot: { prefix: "rl:salesbot", limit: 20, window: 60 },
  salesbotInit: { prefix: "rl:salesbotInit", limit: 5, window: 60 },

  blogCreate: { prefix: "rl:blogCreate", limit: 20, window: 3600 },
  payment: { prefix: "rl:payment", limit: 10, window: 60 },

  blog: { prefix: "rl:blog", limit: 120, window: 60 },
  list: { prefix: "rl:list", limit: 300, window: 60 },

  register: { prefix: "rl:register", limit: 5, window: 3600 },
  changePassword: { prefix: "rl:changePassword", limit: 5, window: 600 },
  authStatus: { prefix: "rl:authStatus", limit: 60, window: 60 },

  forgotPasswordEmail: {
    prefix: "rl:forgotPasswordEmail",
    limit: 5,
    window: 3600,
    keyType: "email",
  },

  forgotPasswordIp: {
    prefix: "rl:forgotPasswordIp",
    limit: 10,
    window: 3600,
    keyType: "ip",
  },

  resetPasswordIp: {
    prefix: "rl:resetPasswordIp",
    limit: 10,
    window: 3600,
    keyType: "ip",
  },
};

let limitersPromise = null;

async function getLimiters() {
  if (limitersPromise) return limitersPromise;

  limitersPromise = (async () => {
    const result = {};

    for (const [name, cfg] of Object.entries(LIMIT_CONFIG)) {
      result[name] = createSlidingLimiter({
        prefix: cfg.prefix,
        limit: Number(process.env[`RL_${name.toUpperCase()}_LIMIT`] || cfg.limit),
        windowSeconds: Number(process.env[`RL_${name.toUpperCase()}_WINDOW`] || cfg.window),
        keyType: cfg.keyType,
      });
    }

    return result;
  })();

  return limitersPromise;
}

// --------------------------------------------------
// Health & readiness
// --------------------------------------------------
app.get("/health", (req, res) => res.json({ ok: true }));

app.get("/ready", async (req, res) => {
  try {
    if (global.__SHUTTING_DOWN__) {
      return res.status(503).json({ status: "shutting_down" });
    }

    const redis = await getRedis();

    if (!redis.isOpen) {
      return res.status(503).json({ status: "redis_not_ready" });
    }

    res.json({ status: "ready" });
  } catch (err) {
    logger.error("Readiness error", err.message, err.stack);
    res.status(503).json({ status: "redis_error" });
  }
});

// --------------------------------------------------
// Square webhook
// --------------------------------------------------
app.use(
  "/api/webhooks/square",
  bodyParser.raw({ type: "*/*" }),
  squareWebhookRoute
);

// --------------------------------------------------
// Body parsing
// --------------------------------------------------
app.use("/api", express.json({ limit: "1mb" }));
app.use("/api", express.urlencoded({ extended: true, limit: "1mb" }));

// --------------------------------------------------
// Redis readiness middleware
// --------------------------------------------------
const waitForRedis = async (req, res, next) => {
  try {
    const redis = await withRedis(req);

    if (!redis.isOpen) {
      return res.status(503).json({ error: "redis_not_ready" });
    }

    next();
  } catch (err) {
    logger.error("Redis unavailable", err.message, err.stack);
    res.status(503).json({ error: "redis_unavailable" });
  }
};

// --------------------------------------------------
// Salesbot session
// --------------------------------------------------
function getSalesbotSessionId(req) {
  const v = req.headers["x-salesbot-session"];
  if (!v) return null;

  const s = String(v).trim();
  if (s.length < 8 || s.length > 128) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(s)) return null;

  return s;
}

// --------------------------------------------------
// Rate limit wrapper
// --------------------------------------------------
const rateLimit = (name) =>
  !isProd
    ? (req, res, next) => next()
    : async (req, res, next) => {
        if (req.method === "OPTIONS") return next();

        try {
          const limiters = await getLimiters();
          const limiter = limiters[name];

          if (!limiter) {
            logger.error("Unknown limiter", { name });
            return next();
          }

          return limiter(req, res, next);
        } catch (err) {
          logger.error("Rate limiter failure", name, err.message, err.stack);
          next();
        }
      };

// --------------------------------------------------
// Metrics (simple example hook)
// --------------------------------------------------
const metrics = {
  rateLimitHits: 0,
  rateLimitBlocks: 0,
};

const aiCostLimiter = makeAiCostLimiter({ getRedis, isProd });

// --------------------------------------------------
// 🚏 Routes (scoped + safe)
// --------------------------------------------------
app.use("/api", waitForRedis);

app.use("/", sitemapRoute);

app.use("/api/register", rateLimit("register"), registerRoute);

app.use("/api/salesbot/init", rateLimit("salesbotInit"), salesbotInitRoute); // must be before salesbot
app.use("/api/salesbot", aiCostLimiter, rateLimit("salesbot"), salesbotRoute);

app.use("/api/leads", rateLimit("leads"), leadsRoute);

app.use("/api/blog/create", rateLimit("blogCreate"), blogCreateRoute);

app.use("/api/blog", rateLimit("blogCreate"), blogAdminRoute);

app.use("/api/change-password", rateLimit("changePassword"), changePasswordRoute);

app.use("/api/contact", rateLimit("contact"), contactRoute);

app.use("/api/payment", rateLimit("payment"), paymentRoute);

app.use("/api/blog/list", rateLimit("list"), listRoute);

app.use("/api/blog/:slug", rateLimit("blog"), blogRoute);

app.use("/api/blog", rateLimit("blog"), blogGetByIdRoute);

app.use("/api/auth/status", rateLimit("authStatus"), authStatusRoute);

app.use("/api/otp/send", rateLimit("otpSend"), otpSendRoute);

app.use("/api/otp/resend", rateLimit("otpSend"), otpResendRoute); // reuse otpSend limiter

app.use("/api/auth/login", rateLimit("login"), authLoginRoute);

app.use("/api/auth/verify-otp", rateLimit("otpVerify"), authVerifyOtpRoute);

app.use("/api/auth/logout", rateLimit("logout"), authLogoutRoute);

app.use("/api/auth/me", rateLimit("authMe"), authMeRoute);

app.use("/api/otp/init", rateLimit("otpInit"), otpInitRoute);

app.use("/api/auth", rateLimit("forgotPasswordIp"), rateLimit("forgotPasswordEmail"), forgotPasswordRoute);

app.post("/api/auth", rateLimit("resetPasswordIp"), resetPasswordRoute);

app.use(slowRequestLogger);

// LAST middleware
app.use((err, req, res, next) => {
  logger.error("Unhandled Express error", {
    error: err.message,
    stack: err.stack,
    path: req.originalUrl,
    method: req.method,
    ip: req.ip
  });

  res.status(err.status || 500).json({
    error: "Internal Server Error"
  });
});

module.exports = app;