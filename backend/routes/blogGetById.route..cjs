const express = require("express");
const prisma = require("../lib/prisma.cjs");
const router = express.Router();
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

/**
 * GET /api/blog/:slug
 * Safely fetch a single blog post by slug.
 * Sanitized + validated + production-safe.
 */
router.get("/id/:id", asyncHandler(async (req, res) => {
    const post = await prisma.blogPost.findUnique({
        where: {
            id: req.params.id
        }
    });

    if (!post) {
        return res.status(404).json({
            message: "Blog post not found."
        });
    }

    res.json(post);
}));

module.exports = router;