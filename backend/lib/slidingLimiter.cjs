const crypto = require("crypto");

async function slidingWindowLimit({
  redis,
  key,
  limit,
  windowSeconds
}) {
  const now = Date.now();
  const windowStart = now - windowSeconds * 1000;

  const requestId = crypto.randomUUID();

  const multi = redis.multi();

  // remove expired requests
  multi.zRemRangeByScore(key, 0, windowStart);

  // count remaining requests
  multi.zCard(key);

  const results = await multi.exec();
  const count = results[1][1];

  if (count >= limit) {
    return {
      allowed: false,
      remaining: 0
    };
  }

  const multi2 = redis.multi();

  multi2.zAdd(key, {
    score: now,
    value: requestId
  });

  multi2.expire(key, windowSeconds);

  await multi2.exec();

  return {
    allowed: true,
    remaining: limit - count - 1
  };
}

module.exports = { slidingWindowLimit };