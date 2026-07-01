const logger = require("./logger.cjs");
const { createClient } = require("redis");

let client;

async function getRedis() {
  if (client && client.isOpen) {
    return client;
  }

  client = createClient({
    url: process.env.REDIS_URL,
  });

  client.on("error", (err) => {
    logger.error("Redis error:", err.message, err.stack);
  });

  await client.connect();
  return client;
}

module.exports = { getRedis };