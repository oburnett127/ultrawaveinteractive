const { createClient } = require("redis");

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
      console.error("[Redis] error:", err);
    });

    await client.connect();
    console.log("✅ Redis connected");

    return client;
  })();

  return redisClientPromise;
}

module.exports = { getRedis };