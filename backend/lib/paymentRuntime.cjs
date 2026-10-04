const { validatePaymentDataKey } = require('./paymentSecrets.cjs');
validatePaymentDataKey();
const { SquareClient } = require('square');
const prisma = require('./prisma.cjs');
const { sendReceiptEmail } = require('./sendReceiptEmail.cjs');
const { makePaymentIntegrity } = require('./paymentIntegrity.cjs');
const { logSquareWebhook } = require('./squareWebhookLog.cjs');
const integrity = makePaymentIntegrity({ prisma, billing: require('./serviceBillingRuntime.cjs').billing, square: new SquareClient({ token: process.env.SQUARE_ACCESS_TOKEN, fetch: require('./providerFetch.cjs').providerFetch(30000) }), sendReceiptEmail });
// HTTP disconnect is not operation completion. Retain in-flight payment work
// through persistence, and reject new service calls once draining starts.
const { trackOperation } = require('./operations.cjs');
const service = new Proxy(integrity, { get(target, key) {
  const value = target[key];
  return typeof value === 'function' ? (...args) => trackOperation(() => value(...args)) : value;
} });
let stopWorker = null;
function startPaymentWorker() {
  validatePaymentDataKey();
  if (stopWorker) return stopWorker;
  let stopped = false;
  let running = null;
  let runningBilling = null;
  const run = () => {
    if (stopped || global.__SHUTTING_DOWN__) return;
    // Separate in-flight lane on the same timer: a large invoice backfill cannot
    // delay checkout retries or receipt jobs. Both lanes participate in draining.
    if (!runningBilling && typeof service.tickBilling === 'function') {
      runningBilling = service.tickBilling(() => stopped || global.__SHUTTING_DOWN__)
        .catch(() => logSquareWebhook('error', 'Invoice worker failed; durable work remains pending', {}))
        .finally(() => { runningBilling = null; });
    }
    if (running) return;
    running = service.tick(() => stopped || global.__SHUTTING_DOWN__).catch(() => logSquareWebhook('error', 'Payment worker failed; durable jobs remain pending', {}))
      .finally(() => { running = null; });
  };
  const timer = setInterval(run, 15_000);
  timer.unref();
  stopWorker = async () => { stopped = true; clearInterval(timer); await Promise.all([running, runningBilling].filter(Boolean)); };
  run();
  return stopWorker;
}
module.exports = { service, startPaymentWorker };
