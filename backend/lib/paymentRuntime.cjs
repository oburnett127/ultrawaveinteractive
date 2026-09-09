const { validatePaymentDataKey } = require('./paymentSecrets.cjs');
validatePaymentDataKey();
const { SquareClient } = require('square');
const prisma = require('./prisma.cjs');
const { sendReceiptEmail } = require('./sendReceiptEmail.cjs');
const { makePaymentIntegrity } = require('./paymentIntegrity.cjs');
const { logSquareWebhook } = require('./squareWebhookLog.cjs');
const service = makePaymentIntegrity({ prisma, square: new SquareClient({ token: process.env.SQUARE_ACCESS_TOKEN }), sendReceiptEmail });
let stopWorker = null;
function startPaymentWorker() {
  validatePaymentDataKey();
  if (stopWorker) return stopWorker;
  let stopped = false;
  let running = null;
  const run = () => {
    if (running || stopped || global.__SHUTTING_DOWN__) return;
    running = service.tick(() => stopped || global.__SHUTTING_DOWN__).catch(() => logSquareWebhook('error', 'Payment worker failed; durable jobs remain pending', {}))
      .finally(() => { running = null; });
  };
  const timer = setInterval(run, 15_000);
  timer.unref();
  stopWorker = async () => { stopped = true; clearInterval(timer); if (running) await running; };
  run();
  return stopWorker;
}
module.exports = { service, startPaymentWorker };
