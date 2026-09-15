// backend/app.cjs
const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const { getRedis } = require("./lib/redis.cjs");
const { makeRateLimit } = require("./middleware/securityRateLimit.cjs");
const logger = require("./lib/logger.cjs");
const { getClientIp } = require("./utils/client-ip.cjs");

// Routes
const squareWebhookRoute = require("./routes/squareWebhook.route.cjs");
const registerRoute = require("./routes/register.route.cjs");
const registerVerifyRoute = require("./routes/registerVerify.route.cjs");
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
const salesbotChallengeRoute = require("./routes/salesbotChallenge.route.cjs");
const salesbotInitRoute = require("./routes/salesbotInit.route.cjs");
const authLoginRoute = require("./routes/authLogin.route.cjs");
const authVerifyOtpRoute = require("./routes/authVerifyOtp.route.cjs");
const authLogoutRoute = require("./routes/authLogout.route.cjs");
const authMeRoute = require("./routes/authMe.route.cjs");
const otpResendRoute = require("./routes/resendOtp.route.cjs");
const otpStatusRoute = require("./routes/otpStatus.route.cjs");
const otpInitRoute = require("./routes/otpInit.route.cjs");
const forgotPasswordRoute = require("./routes/forgotPassword.route.cjs");
const resetPasswordRoute = require("./routes/resetPassword.route.cjs");
const blogAdminRoute = require("./routes/blogAdmin.route.cjs");
const sitemapRoute = require("./routes/sitemap.route.cjs");
const slowRequestLogger = require("./middleware/slowRequestLogger.cjs");

const app = express();
app.use(slowRequestLogger);
const { state, makeReadiness } = require("./lib/operations.cjs");
const readiness = makeReadiness({ state, mysql: () => require("./lib/prisma.cjs").$queryRaw`SELECT 1`, redis: getRedis });
app.get("/health", (req, res) => res.set("Cache-Control", "no-store").json({ ok: true }));
app.get("/ready", async (req, res) => {
  const result = await readiness();
  res.set("Cache-Control", "no-store").status(result.status === "ready" ? 200 : 503).json(result);
});
app.use((req, res, next) => state.draining ? res.status(503).json({ error: "draining" }) : next());
const isProd = process.env.NODE_ENV === "production";

// --------------------------------------------------
// Trust proxy (Cloudflare / Northflank)
// --------------------------------------------------
// Preserve the existing one-hop deployment contract. This requires the immediate
// proxy to sanitize/append forwarding headers and origin ingress to be restricted.
// A hop count alone does NOT authenticate Cloudflare or protect a direct origin.
app.set("trust proxy", 1);

// --------------------------------------------------
// CORS (must be EARLY)
// --------------------------------------------------
const allowedOrigins = [
  ...(!isProd ? ["http://localhost:3000"] : []),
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
// Resolve the configured policy on request, after module initialization.
app.use(require("./middleware/captureIngress.cjs").makeCaptureIngress(name => rateLimit(name)));
app.use(require("./middleware/accountIngress.cjs").makeAccountIngress(name => rateLimit(name, "ip")));
app.use(express.json());

// --------------------------------------------------
// Early middleware (ENABLED)
// --------------------------------------------------
require("./lib/cloudflareNormalize.cjs")(app);
require("./lib/csp.cjs")(app);

// --------------------------------------------------
// Helpers
// --------------------------------------------------
const withRedis = async (req) => {
  if (!req.redis) {
    req.redis = await getRedis();
  }
  return req.redis;
};

// --------------------------------------------------
// Limiters (config-driven)
// --------------------------------------------------
const LIMIT_CONFIG = {
  login: { prefix: "rl:login", limit: 5, window: 300, keyType: "email" },
  logout: { prefix: "rl:logout", limit: 20, window: 60 },
  authMe: { prefix: "rl:authMe", limit: 60, window: 60 },

  otpStatus: { prefix: "rl:otpStatus", limit: 60, window: 60 },
  otpInit: { prefix: "rl:otpInit", limit: 10, window: 300 },
  otpSend: { prefix: "rl:otpSend", limit: 5, window: 300, keyType: "session" },
  otpVerify: { prefix: "rl:otpVerify", limit: 6, window: 300, keyType: "session" },

  contact: { prefix: "rl:contact", limit: 5, window: 600 },
  leads: { prefix: "rl:leads", limit: 5, window: 3600 },

  salesbot: { prefix: "rl:salesbot", limit: 20, window: 60 },
  salesbotInit: { prefix: "rl:salesbotInit", limit: 20, window: 60 },
  salesbotChallenge: { prefix: "rl:salesbotChallenge", limit: 10, window: 60 },

  blogCreate: { prefix: "rl:blogCreate", limit: 100, window: 3600 },
  payment: { prefix: "rl:payment", limit: 10, window: 60 },

  blog: { prefix: "rl:blog", limit: 120, window: 60 },
  list: { prefix: "rl:list", limit: 300, window: 60 },

  register: { prefix: "rl:register", limit: 5, window: 3600 },
  registrationVerify: { prefix: "rl:registrationVerify", limit: 10, window: 300 },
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

    if (!redis.isReady) {
      return res.status(503).json({ error: "redis_not_ready" });
    }

    next();
  } catch (err) {
    logger.error("Redis unavailable for API security checks");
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
const rateLimit = (name, scope = "all") => {
  const cfg = LIMIT_CONFIG[name];
  if (!cfg) throw new Error("Unknown rate-limit policy");
  return makeRateLimit({ name, scope, redisProvider: getRedis, clientIp: getClientIp,
    limit: Number(process.env[`RL_${name.toUpperCase()}_LIMIT`] || cfg.limit),
    windowSeconds: Number(process.env[`RL_${name.toUpperCase()}_WINDOW`] || cfg.window),
  });
};

// --------------------------------------------------
// Metrics (simple example hook)
// --------------------------------------------------
const metrics = {
  rateLimitHits: 0,
  rateLimitBlocks: 0,
};

// --------------------------------------------------
// 🚏 Routes (scoped + safe)
// --------------------------------------------------
// Account responses, including limiter/store errors, must never be cached.
app.use(["/api/auth", "/api/otp", "/api/change-password", "/api/register"], (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

// Retain the established public-read limits; their existing non-security policy
// allows MySQL fallback when Redis is unavailable. Writes keep the required gate.
const publicBlogLimit = rateLimit("blogCreate");
const publicListLimit = rateLimit("list");
app.use("/api/blog", (req, res, next) => req.method === "GET" && !req.path.startsWith("/id/") ? publicBlogLimit(req, res, next) : next());
app.use("/api/blog/list", (req, res, next) => req.method === "GET" ? publicListLimit(req, res, () => listRoute(req, res, next)) : next());
app.use("/api/blog", (req, res, next) => req.method === "GET" && !req.path.startsWith("/id/") ? blogRoute(req, res, next) : next());
app.use("/api", waitForRedis);

app.use("/", sitemapRoute);

app.use("/api/register/verify", rateLimit("registrationVerify", "account"), registerVerifyRoute);
app.use("/api/register", rateLimit("register", "account"), registerRoute);

app.use("/api/salesbot/challenge", salesbotChallengeRoute);
app.use("/api/salesbot/init", salesbotInitRoute); // must be before salesbot
app.use("/api/salesbot", salesbotRoute);

app.use("/api/leads", leadsRoute);

app.use("/api/blog/create", rateLimit("blogCreate"), blogCreateRoute);

app.use("/api/blog", rateLimit("blogCreate"), blogAdminRoute);

app.use("/api/change-password", rateLimit("changePassword"), changePasswordRoute);

app.use("/api/contact", contactRoute);

app.use("/api/payment", rateLimit("payment"), paymentRoute);

app.use("/api/blog", blogGetByIdRoute);

app.use("/api/auth/status", rateLimit("authStatus"), authStatusRoute);

app.use("/api/otp/send", rateLimit("otpSend"), otpSendRoute);

app.use("/api/otp/resend", rateLimit("otpSend"), otpResendRoute); // reuse otpSend limiter

app.use("/api/auth/login", rateLimit("login", "account"), authLoginRoute);

app.use("/api/auth/verify-otp", rateLimit("otpVerify"), authVerifyOtpRoute);

app.use("/api/auth/logout", rateLimit("logout"), authLogoutRoute);

app.use("/api/auth/me", rateLimit("authMe"), authMeRoute);

app.use("/api/otp/init", rateLimit("otpInit"), otpInitRoute);

app.use("/api/auth/forgot-password", rateLimit("forgotPasswordIp"), rateLimit("forgotPasswordEmail"));
app.use("/api/auth", forgotPasswordRoute);

app.use("/api/auth/reset-password", rateLimit("resetPasswordIp"), resetPasswordRoute);

app.use("/api/otp/status", rateLimit("otpStatus"), otpStatusRoute);

// LAST middleware
app.use((err, req, res, next) => {
  logger.error("Unhandled Express error", {
    category: "request_failed",
    requestId: req.id,
    path: req.route?.path || "unmatched",
    method: req.method,
    statusCode: err.status || 500
  });

  res.status(err.status || 500).json({
    error: "Internal Server Error"
  });
});

module.exports = app;
