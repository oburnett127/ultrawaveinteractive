const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { getRedis } = require("../lib/redis.cjs"); // ✅ singleton import
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

// --- Helper: enforce timeout on async tasks ---
async function withTimeout(promise, ms, label) {
  let timeoutId;

  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(
      () => reject(new Error(`${label} check timed out after ${ms}ms`)),
      ms
    );
  });

  try {
    const result = await Promise.race([promise, timeoutPromise]);
    clearTimeout(timeoutId);
    return result;
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

// --- GET /api/health ---
router.get("/health", asyncHandler(async (req, res) => {
  const start = Date.now();

  let redisStatus = "unknown";
  let dbStatus = "unknown";
  let redisLatency = null;
  let dbLatency = null;

  try {
    // --------------------------------------------------
    // 🔴 Redis health check (singleton-safe)
    // --------------------------------------------------
    const redisStart = Date.now();

    try {
      const redis = await withTimeout(
        getRedis(), // ✅ correct singleton usage
        1500,
        "Redis connection"
      );

      const pingResult = await withTimeout(
        redis.ping(),
        1500,
        "Redis ping"
      );

      redisStatus = pingResult === "PONG" ? "connected" : "degraded";
    } catch (err) {
      redisStatus = "error";
      logger.error("[HealthCheck] Redis check failed:", err.message, err.stack);
    }

    redisLatency = Date.now() - redisStart;

    // --------------------------------------------------
    // 🟢 Database health check
    // --------------------------------------------------
    const dbStart = Date.now();

    try {
      await withTimeout(
        prisma.$queryRaw`SELECT 1`,
        2000,
        "Database query"
      );
      dbStatus = "connected";
    } catch (err) {
      dbStatus = "error";
      logger.error("[HealthCheck] Database check failed:", err.message, err.stack);
    }

    dbLatency = Date.now() - dbStart;

    // --------------------------------------------------
    // 📊 Overall status
    // --------------------------------------------------
    const overallStatus =
      redisStatus === "connected" && dbStatus === "connected"
        ? "ok"
        : "degraded";

    return res.status(overallStatus === "ok" ? 200 : 503).json({
      status: overallStatus,
      uptime_seconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      version: process.env.APP_VERSION || "1.0.0",
      latency_ms: Date.now() - start,
      services: {
        redis: { status: redisStatus, latency_ms: redisLatency },
        database: { status: dbStatus, latency_ms: dbLatency },
      },
    });
  } catch (err) {
    logger.error("[HealthCheck] ❌ Unhandled health route error:", err.message, err.stack);

    return res.status(500).json({
      status: "error",
      error: "Internal health check failure.",
      timestamp: new Date().toISOString(),
    });
  }
}));

module.exports = router;