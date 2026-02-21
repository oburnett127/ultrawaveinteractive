// backend/server.cjs

const path = require("path");
require("dotenv").config({
  path: path.join(__dirname, "../.env"),
});

const http = require("http");
const app = require("./app.cjs");
const { disconnectRedisClient } = require("./lib/redisClient.cjs");

const PORT = Number(process.env.PORT) || 8080;

let shuttingDown = false;
let activeWebhooks = 0;

// --------------------------------------------------
// HTTP server (Express ONLY — no Next.js)
// --------------------------------------------------
const server = http.createServer(app);

server.listen(PORT, () => {
  console.log(`✅ Backend API server running on port ${PORT}`);
});

// --------------------------------------------------
// Graceful shutdown
// --------------------------------------------------
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`🛑 ${signal} received. Draining connections...`);

  // Stop accepting new connections
  server.close(async (err) => {
    if (err) {
      console.error("❌ Error closing server", err);
      process.exit(1);
    }

    try {
      console.log("⏳ Waiting for in-flight Square webhooks...");
      while (activeWebhooks > 0) {
        await new Promise((r) => setTimeout(r, 100));
      }

      try {
        await disconnectRedisClient();
      } catch (err) {
        console.error("[Redis shutdown error]", err);
      }

      console.log("✅ Shutdown complete");
      process.exit(0);
    } catch (err) {
      console.error("❌ Shutdown error", err);
      process.exit(1);
    }
  });

  // Hard kill fallback
  setTimeout(() => {
    console.error("⏰ Forced shutdown");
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
  console.error("❌ Uncaught exception", err);
  shutdown("uncaughtException");
});

process.on("unhandledRejection", (err) => {
  console.error("❌ Unhandled rejection", err);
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
