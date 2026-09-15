const { getRedis } = require('./redis.cjs');
const logger = require('./logger.cjs');
const { firstPageKeys } = require('./blogPagination.cjs');
async function optionalCache(operation) {
  try { return await operation(await getRedis()); }
  catch { logger.warn('Public cache unavailable', { category: 'cache_unavailable', operation: 'blog' }); return null; }
}
async function invalidateBlog() {
  await optionalCache(redis => redis.del(firstPageKeys));
}
module.exports = { optionalCache, invalidateBlog };
