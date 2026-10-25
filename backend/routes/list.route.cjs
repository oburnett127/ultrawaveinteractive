const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { getRedis } = require("../lib/redis.cjs");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");
const { parsePagination, cacheKey: paginationCacheKey } = require("../lib/blogPagination.cjs");

const router = express.Router();

// --- GET /api/blog/list ---
router.get("/", asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query);
  if (!pagination) return res.status(400).json({ error: "Invalid blog pagination." });
  const { limit, offset } = pagination;

  try {
    // --- 1️⃣ Optional caching layer ---
    let redis;
    const cacheKey = paginationCacheKey(pagination);
    let cachedData;

    if (cacheKey) try {
      redis = await getRedis();

      cachedData = await redis.get(cacheKey);

      if (cachedData) {
        return res.json(JSON.parse(cachedData));
      }
    } catch (cacheErr) {
      // Cache failures should NEVER break the request
      logger.warn("Public blog cache unavailable", { category: "cache_unavailable" });
    }

    // --- 2️⃣ DB query ---
    const posts = await prisma.blogPost.findMany({
      select: {
        id: true,
        title: true,
        slug: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      skip: offset,
    });

    const responsePayload = { posts };

    // --- 3️⃣ Write to cache (best effort) ---
    if (redis) {
      try {
        await redis.set(cacheKey, JSON.stringify(responsePayload), {
          EX: 60, // cache TTL (seconds) — adjust as desired
        });
      } catch (cacheWriteErr) {
        logger.warn("Public blog cache write unavailable", { category: "cache_unavailable" });
      }
    }

    res.json(responsePayload);
  } catch (err) {
    logger.error("Blog list retrieval failed", { category: "blog_api_failure", statusCode: 500, errorCode: typeof err.code === "string" && /^P[0-9]{4}$/.test(err.code) ? err.code : undefined });
    res.status(500).json({ error: "Failed to load blog posts." });
  }
}));

module.exports = router;
