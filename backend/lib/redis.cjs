const logger = require('./logger.cjs');
const { createClient } = require('redis');
const { deadline } = require('./deadline.cjs');
function makeRedisLifecycle({ factory = createClient, timeoutMs = 2000 } = {}) {
  let client, rawClient, connecting, closing, stopped = false;
  const destroy = target => { if (target?.isOpen) target.destroy(); };
  async function getRedis() {
    if (stopped) throw new Error('Security store unavailable');
    if (connecting) return connecting;
    if (client?.isReady) return client;
    destroy(rawClient);
    const raw = factory({ url: process.env.REDIS_URL, disableOfflineQueue: true,
      socket: { connectTimeout: timeoutMs, reconnectStrategy: false } });
    raw.on('error', () => logger.error('Redis connection unavailable'));
    // Bound every command, including Lua security operations. A timed-out command
    // may have executed: callers fail closed; no automatic command replay.
    const wrapped = new Proxy(raw, { get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      return (...args) => deadline(() => value.apply(target, args), timeoutMs, () => destroy(target));
    } });
    client = wrapped;
    rawClient = raw;
    connecting = deadline(async () => {
      await raw.connect();
      if (stopped || client !== wrapped) destroy(raw);
    }, timeoutMs, () => destroy(raw)).then(() => {
      if (stopped || !raw.isReady) { destroy(raw); throw new Error('Security store unavailable'); }
      return wrapped;
    }).catch(error => { destroy(raw); if (client === wrapped) client = null; throw error; })
      .finally(() => { connecting = null; });
    return connecting;
  }
  function closeRedis() {
    if (closing) return closing;
    stopped = true;
    closing = (async () => {
      try { if (connecting) await connecting; } catch { /* failed initialization already closed */ }
      if (rawClient?.isOpen) {
        try { await deadline(() => rawClient.close(), timeoutMs, () => destroy(rawClient)); } catch { destroy(rawClient); }
      }
      client = rawClient = null;
    })();
    return closing;
  }
  return { getRedis, closeRedis };
}
module.exports = { ...makeRedisLifecycle(), makeRedisLifecycle };
