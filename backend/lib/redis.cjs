const logger = require('./logger.cjs');
const { createClient } = require('redis');
let client;
let connecting;
async function getRedis() {
  if (client?.isReady) return client;
  if (connecting) return connecting;
  if (client?.isOpen) throw new Error('Security store unavailable');
  client = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true,
    socket: { connectTimeout: 5000, reconnectStrategy: false } });
  client.on('error', () => logger.error('Redis connection unavailable'));
  connecting = client.connect().then(() => client).finally(() => { connecting = null; });
  return connecting;
}
module.exports = { getRedis };
