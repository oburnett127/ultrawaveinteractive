// backend/server.cjs

const path = require("path");
require("dotenv").config({
  path: path.join(__dirname, "../.env"),
});

const http = require("http");
const app = require("./app.cjs");
const { disconnectRedisClient } = require("./lib/redisClient.cjs");
const logger = require("./lib/logger.cjs");

const PORT = Number(process.env.PORT) || 8080;

let shuttingDown = false;
let activeWebhooks = 0;

// --------------------------------------------------
// HTTP server (Express ONLY — no Next.js)
// --------------------------------------------------
const server = http.createServer(app);

server.listen(PORT, () => {
  logger.info(`✅ Backend API server running on port ${PORT}`);
});

// --------------------------------------------------
// Graceful shutdown
// --------------------------------------------------
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info(`🛑 ${signal} received. Draining connections...`);

  // Stop accepting new connections
  server.close(async (err) => {
    if (err) {
      logger.error("❌ Error closing server", err.message, err.stack);
      process.exit(1);
    }

    try {
      logger.info("⏳ Waiting for in-flight Square webhooks...");
      while (activeWebhooks > 0) {
        await new Promise((r) => setTimeout(r, 100));
      }

      try {
        await disconnectRedisClient();
      } catch (err) {
        logger.error("[Redis shutdown error]", err.message, err.stack);
      }
      
      logger.info("✅ Shutdown complete");
      process.exit(0);
      
    } catch (err) {
      logger.error("❌ Shutdown error", err.message, err.stack);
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

// ❗ These should NOT call shutdown directly
process.on("uncaughtException", (err) => {
  logger.error("❌ Uncaught exception", err.message, err.stack);
  shutdown("uncaughtException");
});

process.on("unhandledRejection", (err) => {
  logger.error("❌ Unhandled rejection", err.message, err.stack);
  shutdown("unhandledRejection");
});

// --------------------------------------------------
// Export webhook counter hooks (IMPORTANT)
// --------------------------------------------------
module.exports = {
  server,
  incrementWebhook: () => activeWebhooks++,
  decrementWebhook: () => activeWebhooks--,
};
