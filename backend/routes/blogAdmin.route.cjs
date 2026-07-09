// backend/routes/blogAdmin.route.cjs
const express = require("express");
const sanitizeHtml = require("sanitize-html");
const prisma = require("../lib/prisma.cjs");
const logger = require("../lib/logger.cjs");
const { getRedis } = require("../lib/redis.cjs");
const { requireAuth } = require("../guards/requireOtpVerified.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const router = express.Router();

function makeSlug(title) {
  return title
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function cleanBlogHtml(html) {
  return sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat([
      "img",
      "h1",
      "h2",
      "h3",
      "pre",
      "code",
    ]),
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      img: ["src", "alt", "title", "width", "height", "loading"],
      a: ["href", "name", "target", "rel"],
    },
    allowedSchemes: ["http", "https", "mailto"],
  });
}

router.put("/:id", requireAuth, asyncHandler(async(req, res) => {
  try {
    if (!req.auth?.isAdmin) {
      return res.status(403).json({ message: "Forbidden." });
    }

    const { id } = req.params;
    const { title, content } = req.body;

    if (!id) {
      return res.status(400).json({ message: "Missing blog post id." });
    }

    if (!title || !content) {
      return res.status(400).json({
        message: "Title and content are required.",
      });
    }

    const existingPost = await prisma.blogPost.findUnique({
      where: { id },
    });

    if (!existingPost) {
      return res.status(404).json({
        message: "Blog post not found.",
      });
    }

    const newSlug = makeSlug(title);
    const sanitizedContent = cleanBlogHtml(content);

    const slugConflict = await prisma.blogPost.findFirst({
      where: {
        slug: newSlug,
        NOT: {
          id,
        },
      },
    });

    if (slugConflict) {
      return res.status(409).json({
        message: "Another blog post already uses this slug.",
      });
    }

    const updatedPost = await prisma.blogPost.update({
      where: { id },
      data: {
        title,
        slug: newSlug,
        content: sanitizedContent,
      },
    });

    const redis = await getRedis();

    await redis.del("sitemap:xml");

    return res.status(200).json({
      message: "Blog post updated successfully.",
      post: updatedPost,
    });
  } catch (error) {
    logger.error("Blog post update failed", {
      message: error.message,
      stack: error.stack,
    });

    return res.status(500).json({
      message: "An error occurred while updating the blog post.",
    });
  }
}));

router.delete("/:id", requireAuth, asyncHandler(async(req, res) => {
  try {
    if (!req.auth?.isAdmin) {
      return res.status(403).json({ message: "Forbidden." });
    }

    const { id } = req.params;

    const existingPost = await prisma.blogPost.findUnique({
      where: { id },
    });

    if (!existingPost) {
      return res.status(404).json({
        message: "Blog post not found.",
      });
    }

    await prisma.blogPost.delete({
      where: { id },
    });

    const redis = await getRedis();

    await redis.del("sitemap:xml");

    return res.status(200).json({
      message: "Blog post deleted successfully.",
    });
  } catch (error) {
    logger.error("Blog post delete failed", {
      message: error.message,
      stack: error.stack,
    });

    return res.status(500).json({
      message: "An error occurred while deleting the blog post.",
    });
  }
}));

module.exports = router;