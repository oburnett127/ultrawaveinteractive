const { randomUUID } = require('node:crypto');
const SCRIPT = `
local t = redis.call('TIME'); local now = tonumber(t[1])*1000 + math.floor(tonumber(t[2])/1000)
local wait = 0
for i,key in ipairs(KEYS) do
 local limit = tonumber(ARGV[i*2]); local window = tonumber(ARGV[i*2+1])
 redis.call('ZREMRANGEBYSCORE', key, '-inf', now-window)
 if redis.call('ZCARD',key) >= limit then
  local oldest = redis.call('ZRANGE',key,0,0,'WITHSCORES')
  wait = math.max(wait, math.ceil((tonumber(oldest[2])+window-now)/1000))
 end
end
if wait > 0 then return {0,wait} end
for i,key in ipairs(KEYS) do
 redis.call('ZADD',key,now,ARGV[1]); redis.call('PEXPIRE',key,ARGV[i*2+1])
end
return {1,0}`;
async function slidingWindowLimit({ redis, buckets }) {
  if (!Array.isArray(buckets) || !buckets.length || buckets.length > 8) throw new Error('Invalid limiter configuration');
  const args = [randomUUID()];
  for (const { key, limit, windowSeconds } of buckets) {
    if (typeof key !== 'string' || key.length > 256 || !key.length || !Number.isSafeInteger(limit) || limit <= 0 || !Number.isSafeInteger(windowSeconds) || windowSeconds <= 0) throw new Error('Invalid limiter configuration');
    args.push(String(limit), String(windowSeconds * 1000));
  }
  const [allowed, retryAfter] = await redis.eval(SCRIPT, { keys: buckets.map(b=>b.key), arguments: args });
  return { allowed: allowed === 1, retryAfter };
}
module.exports = { slidingWindowLimit };
