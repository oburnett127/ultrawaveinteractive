//new version
const { PrismaClient } = require("@prisma/client");
const logger = require("./logger.cjs");

const prisma = new PrismaClient({
    log: [
      { level: "error", emit: "event" },
      { level: "query", emit: "event" },
    ]
});

prisma.$on("error", (e) => {
  logger.error("Prisma error", {
    target: e.target,
    message: e.message,
  });
});

prisma.$on("query", (e) => {
  if (e.duration > 500) {
    logger.warn("Slow database query", {
      durationMs: e.duration,
      target: "prisma",
    });
  }
});

module.exports = prisma;