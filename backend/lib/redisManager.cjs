// /lib/redisManager.cjs
const { createClient } = require("redis");
const logger = require("./logger.cjs");

let redisClient;

async function getClient() {
  if (!redisClient) {
    const useTLS = process.env.REDIS_USE_TLS === "true";
    const url = process.env.REDIS_URL;

    redisClient = createClient({
      url,
      socket: useTLS ? { tls: true } : {},
    });

    redisClient.on("error", (err) => {
      logger.error("❌ Redis Client Error:", err.message, err.stack);
    });

    await redisClient.connect();
  }

  return redisClient;
}

async function ensureRedisConnected() {
  try {
    const client = await getClient();
    await client.ping();
    logger.info("✅ Redis connected");
  } catch (err) {
    logger.error("❌ Failed to connect to Redis:", err.message, err.stack);
    throw err;
  }
}

module.exports = {
  getClient,
  ensureRedisConnected,
};
