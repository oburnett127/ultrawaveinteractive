// /routes/blogCreate.route.cjs
const express = require("express");
const prisma = require("../lib/prisma.cjs");
const sanitizeHtml = require("sanitize-html");
const { generateSlug } = require("../utils/generateSlug");
const { requireAuth } = require("../guards/requireOtpVerified.cjs");
const { sanitizeBlogTitle, sanitizeMarkdownContent } = require("../lib/sanitizers.cjs");
const logger = require("../lib/logger.cjs");
const { hash } = require('../lib/safeLog.cjs');
const asyncHandler = require("../lib/asyncHandler.cjs");
const { invalidateBlog } = require("../lib/blogCache.cjs");

const router = express.Router();
const { makeBlogWrites, BlogConflict } = require("../lib/blogWrites.cjs");
const writes = makeBlogWrites(prisma);

// -----------------------------------------
// JSON body limit (protects DB + server)
// -----------------------------------------
router.use(express.json({ limit: "2mb" }));

// -----------------------------------------
// POST /api/blog/create
// Admin-only
// -----------------------------------------
router.post("/", requireAuth, asyncHandler(async (req, res) => {
  try {
    // -------------------------------------
    // 1) Auth check
    // -------------------------------------
    const user = req.auth;
    if (!user) {
      return res.status(401).json({ error: "Unauthorized." });
    }

    const origin = req.headers.origin;

    if (
      origin !== "https://ultrawaveinteractive.com"
    ) {
      return res
        .status(403)
        .json({ error: "Invalid origin" });
    }

    // Admin-only blog creation
    if (!user.isAdmin) {
      logger.warn(
        `[BlogCreate] Unauthorized attempt by user ${hash(user.email) || user.id}`
      );
      return res.status(403).json({ error: "Forbidden." });
    }

    // -------------------------------------
    // 2) Validate body
    // -------------------------------------
    let { title, content, requestId } = req.body || {};
    if (typeof requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) return res.status(400).json({ error: "A UUID publication requestId is required." });

    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({ error: "Title is required." });
    }

    if (typeof content !== "string" || !content.trim()) {
      return res.status(400).json({ error: "Content is required." });
    }

    // Canonicalize inputs
    title = sanitizeBlogTitle(title.trim());
    const markdownSanitized = sanitizeMarkdownContent(content, {
      allowedTags: sanitizeHtml.defaults.allowedTags.concat([
        "img",
        "Image",
        "h1",
        "h2",
        "h3",
        "blockquote",
      ]),
      allowedAttributes: {
        "*": ["href", "src", "alt", "title", "target"],
      },
      allowedSchemes: ["http", "https", "mailto"],
      disallowedTagsMode: "discard",
    });


    // -------------------------------------
    // 3) Convert Markdown → HTML THEN sanitize HTML
    // -------------------------------------
    const { marked } = await import("marked");
    const htmlConverted = marked(markdownSanitized);

    const cleanContent = sanitizeHtml(htmlConverted, {
      allowedTags: sanitizeHtml.defaults.allowedTags.concat([
        "img",
        "Image",
        "h1",
        "h2",
        "h3",
        "blockquote",
        "p",
        "pre",
        "code",
        "strong",
        "em",
        "ul",
        "ol",
        "li",
        "hr",
      ]),
      allowedAttributes: {
        "*": ["href", "src", "alt", "title", "target", "rel"],
      },
      allowedSchemes: ["http", "https", "mailto"],
      disallowedTagsMode: "discard",
    });

    // -------------------------------------
    // 4) Generate safe slug
    // -------------------------------------
    // Replay before slug allocation: later publications/deletion cannot make an
    // already committed intent fail or allocate another article.
    const previous = await writes.replay({ authorId: String(req.auth.userId), requestId, title, content: cleanContent });
    if (previous) return res.status(201).json({ message: "Blog post created successfully.", post: previous });
    const baseSlug = generateSlug(title);
    let slug = baseSlug;
    let attempt = 1;
    const MAX_SLUG_ATTEMPTS = 50;

    while (attempt <= MAX_SLUG_ATTEMPTS) {
      const exists = await prisma.blogPost.findUnique({ where: { slug } });
      if (!exists) break;
      slug = `${baseSlug}-${attempt}`;
      attempt++;
    }

    if (attempt > MAX_SLUG_ATTEMPTS) {
      logger.error("[BlogCreate] ❌ Slug generation loop detected.");
      return res.status(500).json({
        error: "Could not generate a unique URL for this post.",
      });
    }

    // -------------------------------------
    // 5) Create post safely
    // -------------------------------------
    const newPost = await writes.create({ title, slug, content: cleanContent,
      authorId: String(req.auth.userId), requestId });

    await invalidateBlog();

    // -------------------------------------
    // 6) Return response
    // -------------------------------------
    return res.status(201).json({
      message: "Blog post created successfully.",
      post: newPost,
    });
  } catch (error) {
    logger.error("Blog create failed", { operation: "blog_create", errorCode: error.code });

    if (error instanceof BlogConflict) return res.status(409).json({ error: error.message });
    // Prisma: Unique constraint
    if (error.code === "P2002") {
      return res.status(409).json({ error: "A post with this slug already exists." });
    }

    // Prisma: Value too long
    if (error.code === "P2000") {
      return res.status(400).json({ error: "Content is too large for database column." });
    }

    return res.status(500).json({
      error: "Internal server error while creating blog post.",
      message: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
}));

module.exports = router;
