const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 200;
const MAX_OFFSET = 10000;

function integer(value, fallback, minimum, maximum) {
  if (value === undefined) return fallback;
  // Query values must be decimal strings, never coerced arrays or other shapes.
  if (typeof value !== 'string' || value !== value.trim() || !/^(0|[1-9][0-9]*)$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null;
}

function parsePagination(query) {
  if (Object.keys(query).some(key => /^(limit|offset)\[/.test(key))) return null;
  const limit = integer(query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
  const offset = integer(query.offset, 0, 0, MAX_OFFSET);
  return limit === null || offset === null ? null : { limit, offset };
}

// Cache first pages only: at most MAX_LIMIT keys, including the pre-existing 200.
const firstPageKeys = Array.from({ length: MAX_LIMIT }, (_, i) => `blog:list:${i + 1}:0`);
function cacheKey({ limit, offset }) {
  return offset === 0 ? firstPageKeys[limit - 1] : null;
}

module.exports = { DEFAULT_LIMIT, MAX_LIMIT, MAX_OFFSET, parsePagination, cacheKey, firstPageKeys };
