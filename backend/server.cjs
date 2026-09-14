// backend/server.cjs

const path = require("path");
if (process.env.NODE_ENV !== 'production') require("dotenv").config({
  path: path.join(__dirname, ".env"), quiet: true,
});
let config;
try {
  config = require('./lib/startupConfig.cjs').validateStartupConfig();
} catch (error) {
  console.error(`Startup configuration rejected: ${error.message}`);
  process.exit(1);
}

const http = require("http");
const app = require("./app.cjs");
const { closeRedis } = require('./lib/redis.cjs');
const logger = require('./lib/logger.cjs');
const prisma = require('./lib/prisma.cjs');
const { state, makeShutdown, waitForOperations } = require('./lib/operations.cjs');
const { startPaymentWorker } = require('./lib/paymentRuntime.cjs');
const server = http.createServer(app);
server.requestTimeout = 15000;
server.headersTimeout = 10000;
let stopWorker = async () => {};
const shutdown = makeShutdown({ state, server, stopWorker: () => stopWorker(),
  waitOperations: waitForOperations, disconnect: () => prisma.$disconnect(), closeRedis, finish: code => { logger.info('Shutdown completed', { category: code === 0 ? 'clean' : 'forced' }); process.exit(code); } });
server.listen(config.port, () => {
  stopWorker = startPaymentWorker();
  state.started = true;
  logger.info('Backend listening', { port: config.port });
});
server.on('error', () => { logger.error('HTTP listener failed'); shutdown(true); });
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('unhandledRejection', () => { logger.error('Unhandled rejection'); shutdown(true); });
process.on('uncaughtException', () => { logger.error('Uncaught exception'); shutdown(true); });
module.exports = { server };
