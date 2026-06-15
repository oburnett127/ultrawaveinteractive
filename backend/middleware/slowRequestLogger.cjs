// backend/middleware/slowRequestLogger.cjs

const logger = require("../lib/logger.cjs");

const SLOW_REQUEST_MS = Number(process.env.SLOW_REQUEST_MS) || 1000;

function slowRequestLogger(req, res, next) {
  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const end = process.hrtime.bigint();
    const durationMs = Number(end - start) / 1_000_000;

    if (durationMs < SLOW_REQUEST_MS) {
      return;
    }

    logger.warn("Slow request", {
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs),
      ipHash: req.ipHash || undefined,
      userId: req.user?.id || undefined,
      userAgent: req.get("user-agent"),
      contentLength: res.get("content-length") || undefined,
    });
  });

  next();
}

module.exports = slowRequestLogger;