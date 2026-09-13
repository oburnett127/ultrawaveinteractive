// /backend/lib/redisClient.cjs
const { createClient } = require("redis");
const { RateLimiterRedis } = require("rate-limiter-flexible");
const logger = require('./logger.cjs');

let redisClient;
let heartbeatInterval;

async function createRedisClient() {
  if (redisClient?.isReady) {
    return redisClient;
  }

  if (redisClient && !redisClient.isOpen) {
    redisClient = null;
  }

  const url =
    process.env.REDIS_URL ||
    (process.env.REDIS_PASSWORD
      ? `redis://:${process.env.REDIS_PASSWORD}@${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`
      : `redis://${process.env.REDIS_HOST || "127.0.0.1"}:${process.env.REDIS_PORT || 6379}`);

  const isTLS = url.startsWith("rediss://");

  redisClient = createClient({
    url,
    socket: {
      tls: isTLS,
      rejectUnauthorized: false,
      reconnectStrategy: (retries) => Math.min(retries * 200, 5000),
    },
  });

  redisClient.on("error", (err) => {
    logger.error("[Redis error]", {
      error: err.message,
      stack: err.stack,
    });
  });

  await redisClient.connect();

  return redisClient;
}

// ✅ Gracefully close the Redis connection
async function disconnectRedisClient() {
  if (redisClient) {
    logger.info("[Redis 🔌] Closing connection...");
    clearInterval(heartbeatInterval);

    try {
      await redisClient.quit();
      logger.info("[Redis ✅] Connection closed cleanly");
    } catch (err) {
      logger.warn("[Redis ⚠️] Error during disconnect:", err.message, err.stack);
    }
  }
}

function limiterFactory({ redisClient, points, duration, blockDuration, keyPrefix }) {
  if (!redisClient) throw new Error("Redis client is not initialized for limiter factory.");

  return new RateLimiterRedis({
    storeClient: redisClient,
    keyPrefix,
    points,
    duration,
    blockDuration,
  });
}

module.exports = {
  createRedisClient,
  disconnectRedisClient,
  limiterFactory,
};
