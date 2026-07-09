const express = require("express");
const prisma = require("../lib/prisma.cjs");
const sitePages = require("../config/sitePages.cjs");
const { getRedis } = require("../lib/redis.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

const SITE_URL = "https://ultrawaveinteractive.com";
const SITEMAP_CACHE_KEY = "sitemap:xml";
const CACHE_SECONDS = 900; // 15 minutes

router.get("/sitemap.xml", asyncHandler(async (req, res) => {
  try {
    const redis = await getRedis();

    const cached = await redis.get(SITEMAP_CACHE_KEY);

    if (cached) {
      res.header("Content-Type", "application/xml");
      res.header("Cache-Control", "public, max-age=900");
      return res.send(cached);
    }

    const posts = await prisma.blogPost.findMany({
      where: {
        published: true, // remove if your model doesn't have this field
      },
      select: {
        slug: true,
        updatedAt: true,
      },
      orderBy: {
        updatedAt: "desc",
      },
    });

    let xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`;

    for (const page of sitePages) {
        xml += `
            <url>
                <loc>${SITE_URL}${page}</loc>
                <changefreq>monthly</changefreq>
                <priority>${page === "" ? "1.0" : "0.8"}</priority>
            </url>`;
    }

    // Blog posts
    for (const post of posts) {
      xml += `
        <url>
            <loc>${SITE_URL}/blog/${post.slug}</loc>
            <lastmod>${post.updatedAt.toISOString()}</lastmod>
            <changefreq>monthly</changefreq>
            <priority>0.7</priority>
        </url>`;
    }

    xml += `</urlset>`;

    await redis.setEx(SITEMAP_CACHE_KEY, CACHE_SECONDS, xml);

    res.header("Content-Type", "application/xml");
    res.header("Cache-Control", "public, max-age=900");
    res.send(xml);
  } catch (err) {
    console.error(err);
    res.status(500).send("Unable to generate sitemap.");
  }
}));

module.exports = router;