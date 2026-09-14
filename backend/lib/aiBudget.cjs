const {randomUUID} = require('node:crypto');
const {CaptureError} = require('./captureInput.cjs');
const RESERVE = `
if redis.call('EXISTS',KEYS[1]) == 1 then return 0 end
for i=2,#KEYS do
 local raw=redis.call('GET',KEYS[i]) or '0'
 local value=tonumber(raw)
 if not string.match(raw,'^%d+$') or not value or value>9007199254740991 then return redis.error_reply('Invalid accounting state') end
 if value+tonumber(ARGV[1])>tonumber(ARGV[i+1]) then return 0 end
end
for i=2,#KEYS do
 redis.call('INCRBY',KEYS[i],ARGV[1]); redis.call('EXPIRE',KEYS[i],ARGV[2])
end
redis.call('SET',KEYS[1],ARGV[1],'EX',ARGV[2]); return 1`;
const SETTLE = `
local reserved=redis.call('GET',KEYS[1])
if reserved=='settled' then return 1 end
if not reserved or not tonumber(reserved) then return redis.error_reply('Missing reservation') end
local delta=tonumber(ARGV[1])-tonumber(reserved)
for i=2,#KEYS do
 local raw=redis.call('GET',KEYS[i]) or ''
 local value=tonumber(raw)
 if not string.match(raw,'^%d+$') or not value or value>9007199254740991 or value<tonumber(reserved) then return redis.error_reply('Missing accounting bucket') end
end
for i=2,#KEYS do redis.call('INCRBY',KEYS[i],delta) end
redis.call('SET',KEYS[1],'settled','KEEPTTL'); return 1`;
function dayKeyUTC() { return new Date().toISOString().slice(0,10).replaceAll('-',''); }
async function reserve(redis,buckets,units,ttl) {
  if (!Number.isSafeInteger(units) || units <= 0 || !Number.isSafeInteger(ttl) || ttl < 1 || !Array.isArray(buckets) || !buckets.length || buckets.some(b => typeof b.key !== 'string' || !b.key || !Number.isSafeInteger(b.cap) || b.cap <= 0) || new Set(buckets.map(b => b.key)).size !== buckets.length) throw new Error('Invalid reservation');
  const keys = ['ai:cost:v3:reservation:'+randomUUID(),...buckets.map(b=>b.key)];
  const allowed = await redis.eval(RESERVE,{keys,arguments:[String(units),String(ttl),...buckets.map(b=>String(b.cap))]});
  if (allowed!==1) throw new CaptureError('AI usage limit reached. Please try again later.',429);
  return {keys,units};
}
async function settle(redis,reservation,actual) {
  if (!Number.isSafeInteger(actual)||actual<0) throw new Error('Invalid settlement');
  await redis.eval(SETTLE,{keys:reservation.keys,arguments:[String(actual)]});
}
module.exports = {dayKeyUTC,reserve,settle};
