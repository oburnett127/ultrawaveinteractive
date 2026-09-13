// backend/server.cjs

const path = require("path");
if (process.env.NODE_ENV !== 'production') require("dotenv").config({
  path: path.join(__dirname, ".env"), quiet: true,
});
let config;
try {
  config = require('./lib/startupConfig.cjs').validateStartupConfig();
} catch (error) {
  console.error(`Startup configuration rejected: ${error.message}`);
  process.exit(1);
}

const http = require("http");
const app = require("./app.cjs");
const { disconnectRedisClient } = require("./lib/redisClient.cjs");
const logger = require("./lib/logger.cjs");
const prisma = require("./lib/prisma.cjs");

const PORT = config.port;

let shuttingDown = false;
let activeWebhooks = 0;
const { startPaymentWorker } = require("./lib/paymentRuntime.cjs");
const stopPaymentWorker = startPaymentWorker();

// --------------------------------------------------
// HTTP server (Express ONLY — no Next.js)
// --------------------------------------------------
const server = http.createServer(app);

server.listen(PORT, () => {
  logger.info(`✅ Backend API server running on port ${PORT}`);
});

server.on("error", (err) => {
  logger.error("Server startup error", {
    error: err.message,
    stack: err.stack
  });

  process.exit(1);
});

// --------------------------------------------------
// Graceful shutdown
// --------------------------------------------------
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  global.__SHUTTING_DOWN__ = true;
  logger.info(`🛑 ${signal} received. Draining connections...`);

  // Stop accepting new connections
  server.close(async (err) => {
    if (err) {
      logger.error("❌ Error closing server", {
        error: err.message,
        stack: err.stack
      });
      process.exit(1);
    }

    try {
      logger.info("⏳ Waiting for in-flight Square webhooks...");
      while (activeWebhooks > 0) {
        await new Promise((r) => setTimeout(r, 100));
      }

      try {
        await stopPaymentWorker();
        await prisma.$disconnect();
      } catch (err) {
        logger.error("[Prisma shutdown error]", {
          error: err.message,
          stack: err.stack
        });
      }

      try {
        await disconnectRedisClient();
      } catch (err) {
        logger.error("[Redis shutdown error]", {
          error: err.message,
          stack: err.stack
        });
      }
    
      logger.info("✅ Shutdown complete");
      process.exit(0);
      
    } catch (err) {
      logger.error("❌ Shutdown error", {
        error: err.message,
        stack: err.stack
      });
      process.exit(1);
    }
  });

  // Hard kill fallback
  setTimeout(() => {
    logger.error("⏰ Forced shutdown");
    process.exit(1);
  }, 20_000).unref();
}

// --------------------------------------------------
// Signals
// --------------------------------------------------
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

// Unhandled Promise Rejections
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled Rejection", {
    reason: reason?.message || reason,
    stack: reason?.stack
  });

  shutdown("UNHANDLED_REJECTION");
});

// Uncaught Exceptions (crashes)
process.on("uncaughtException", (err) => {
  logger.error("Uncaught Exception", {
    error: err.message,
    stack: err.stack
  });

  // Optional but recommended in production:
  process.exit(1);
});

// --------------------------------------------------
// Export webhook counter hooks (IMPORTANT)
// --------------------------------------------------
module.exports = {
  server,
  incrementWebhook: () => activeWebhooks++,
  decrementWebhook: () => {
    activeWebhooks = Math.max(0, activeWebhooks - 1);
  },
};
