const { createClient } = require("redis");
const logger = require("./logger.cjs");

let redisClientPromise = null;

async function getRedis() {
  if (redisClientPromise) {
    return redisClientPromise;
  }

  redisClientPromise = (async () => {
    const client = createClient({
      url: process.env.REDIS_URL,
    });

    client.on("error", (err) => {
      logger.error("[Redis] error:", err);
    });

    await client.connect();
    //logger.info("✅ Redis connected");

    return client;
  })();

  return redisClientPromise;
}

module.exports = { getRedis };