const { getRedis } = require('./redis.cjs');
const logger = require('./logger.cjs');
async function optionalCache(operation) {
  try { return await operation(await getRedis()); }
  catch { logger.warn('Public cache unavailable', { category: 'cache_unavailable', operation: 'blog' }); return null; }
}
async function invalidateBlog() {
  await optionalCache(redis => redis.del('blog:list:200:0'));
}
module.exports = { optionalCache, invalidateBlog };
