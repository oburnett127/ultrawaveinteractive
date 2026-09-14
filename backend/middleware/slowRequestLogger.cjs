const { randomUUID } = require('node:crypto');
const logger = require('../lib/logger.cjs');
function makeInstrumentation({ log = logger, slowMs = Number(process.env.SLOW_REQUEST_MS) || 1000 } = {}) {
  return (req, res, next) => {
    // Server-controlled IDs avoid upstream credentials or attacker text entering logs.
    req.id = randomUUID();
    res.setHeader('X-Request-ID', req.id);
    const start = process.hrtime.bigint();
    let logged = false;
    const complete = () => {
      if (logged) return;
      logged = true;
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      const category = !res.writableFinished ? 'aborted' : res.statusCode >= 500 ? 'failed' : durationMs >= slowMs ? 'slow' : 'complete';
      log[category === 'failed' ? 'error' : category === 'complete' ? 'info' : 'warn']('Request completed', {
        requestId: req.id, method: req.method, path: req.route ? `${req.baseUrl || ''}${req.route.path}` : 'unmatched',
        statusCode: res.statusCode, durationMs: Math.round(durationMs), category,
      });
    };
    res.once('finish', complete); res.once('close', complete);
    if (log.withRequest) log.withRequest(req.id, next); else next();
  };
}
module.exports = makeInstrumentation();
module.exports.makeInstrumentation = makeInstrumentation;
