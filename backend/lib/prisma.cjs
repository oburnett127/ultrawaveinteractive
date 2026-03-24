const { PrismaClient } = require("@prisma/client");

let prisma;

if (!global.__backend_prisma) {
  global.__backend_prisma = new PrismaClient({
    log: ['error']
  });
}

prisma = global.__backend_prisma;

module.exports = prisma;

