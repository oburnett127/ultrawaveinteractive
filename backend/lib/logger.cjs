const winston = require('winston');
const { AsyncLocalStorage } = require('node:async_hooks');
const requestContext = new AsyncLocalStorage();
// Only classified metadata crosses the log boundary. Never serialize errors,
// requests, provider responses, payloads, headers, or arbitrary nested objects.
const fields = new Set(['requestId','method','path','statusCode','durationMs','category','operation','eventId','eventType','paymentId','attemptId','userId','ipHash','emailHash','port','target','localPaymentId','errorType','errorCode','failedAttempts']);
function safeRecord(message, metadata) {
  const record = { message: typeof message === 'string' ? message.slice(0, 256).replace(/[\r\n]/g, ' ').replace(/\b[\w.+-]+@[\w.-]+\b/g, '[email]').replace(/(?:https?|rediss?|mysql):\/\/\S+/gi, '[url]') : 'Application event' };
  try {
    for (const key of fields) {
      const descriptor = metadata && Object.getOwnPropertyDescriptor(metadata, key);
      const value = descriptor?.value;
      if (typeof value === 'number' && Number.isFinite(value)) record[key] = value;
      else if (typeof value === 'string' && /^[a-zA-Z0-9_./: -]{1,160}$/.test(value)) record[key] = value;
    }
    // Preserve the existing Square source-location allowlist without serializing
    // an arbitrary stack, nested object, accessor, or provider response.
    const locations = metadata && Object.getOwnPropertyDescriptor(metadata, 'locations')?.value;
    if (Array.isArray(locations)) {
      const safeLocations = [];
      for (let index = 0; index < 5; index++) {
        const location = Object.getOwnPropertyDescriptor(locations, String(index))?.value;
        if (typeof location === 'string' && /^[A-Za-z0-9_.-]+\.(?:cjs|mjs|js):\d+:\d+$/.test(location) && location.length <= 160) safeLocations.push(location);
      }
      if (safeLocations.length) record.locations = safeLocations;
    }
  } catch { /* malformed metadata cannot break application work */ }
  if (requestContext.getStore()) record.requestId = requestContext.getStore();
  return record;
}
const sink = winston.createLogger({ level: process.env.LOG_LEVEL || 'info', format: winston.format.combine(winston.format.timestamp(), winston.format.json()), transports: [new winston.transports.Console()], exitOnError: false });
const logger = {};
for (const level of ['error','warn','info','debug']) logger[level] = (message, metadata) => {
  try { sink.log({ level, ...safeRecord(message, metadata) }); } catch { /* logging is best effort */ }
};
logger.safeRecord = safeRecord;
logger.withRequest = (id, work) => requestContext.run(id, work);
module.exports = logger;
