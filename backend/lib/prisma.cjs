//new version
const { PrismaClient } = require("@prisma/client");
const logger = require("./logger.cjs");

// Prisma MySQL engine deadlines apply to query I/O and connection/pool waits.
// Explicit transaction options in payment/capture code retain their contracts.
const datasource = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
if (datasource) for (const [key, seconds] of Object.entries({ connect_timeout: 3, pool_timeout: 3, socket_timeout: 10 })) datasource.searchParams.set(key, String(seconds));
const prisma = new PrismaClient({
    ...(datasource ? { datasourceUrl: datasource.href } : {}),
    log: [
      { level: "error", emit: "event" },
      { level: "query", emit: "event" },
    ]
});

prisma.$on("error", () => {
  // Query errors can contain credential values or duplicate email identifiers.
  logger.error("Database operation unavailable", { category: "database_failure" });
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