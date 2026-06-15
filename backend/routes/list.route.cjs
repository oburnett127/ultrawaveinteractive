const express = require("express");
const prisma = require("../lib/prisma.cjs");
const { getRedis } = require("../lib/redis.cjs"); // adjust path
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

// --- Rate limiter: 100 blog list requests per 15 minutes per IP ---
// const blogListLimiter = rateLimit({
//   windowMs: 15 * 60 * 1000,
//   max: 100,
//   message: { error: "Too many requests. Please slow down." },
//   standardHeaders: true,
//   legacyHeaders: false,
// });

// --- GET /api/blog/list ---
router.get("/list", asyncHandler(async (req, res) => {
  const start = Date.now();

  const limit = Math.min(parseInt(req.query.limit, 10) || 10, 50);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

  try {
    // --- 1️⃣ Optional caching layer ---
    let redis;
    let cacheKey;
    let cachedData;

    try {
      redis = await getRedis(); // ✅ singleton access

      cacheKey = `blog:list:${limit}:${offset}`;

      cachedData = await redis.get(cacheKey);

      if (cachedData) {
        return res.json(JSON.parse(cachedData));
      }
    } catch (cacheErr) {
      // Cache failures should NEVER break the request
      logger.warn("[BlogList] Redis cache miss/error:", cacheErr.message, cacheErr.stack);
    }

    // --- 2️⃣ DB query ---
    const posts = await prisma.blogPost.findMany({
      orderBy: { createdAt: "desc" },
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
        //logger.warn("[BlogList] Redis cache write failed:", cacheWriteErr.message);
      }
    }

    res.json(responsePayload);
  } catch (err) {
    logger.error("[BlogList] error:", err.message, err.stack);
    res.status(500).json({ error: "Failed to load blog posts." });
  }
}));

module.exports = router;
