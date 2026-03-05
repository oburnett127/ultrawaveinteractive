function dayKeyUTC() {
  // Use UTC so “day” is consistent across infra.
  const d = new Date();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

// Atomic "reserve budget" using INCRBY + set TTL if new.
async function reserveCents(redis, key, cents, ttlSeconds) {
  // Redis INCRBY returns the new total
  const total = await redis.incrBy(key, cents);

  // First time this key is created, ensure it expires
  if (total === cents) {
    await redis.expire(key, ttlSeconds);
  }

  return total;
}

async function refundCents(redis, key, cents) {
  // Refund means decrement.
  // Don't worry if it goes negative briefly; clamp on read if you want.
  return redis.decrBy(key, cents);
}

module.exports = { dayKeyUTC, reserveCents, refundCents };