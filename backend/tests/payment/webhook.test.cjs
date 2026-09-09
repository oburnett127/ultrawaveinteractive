const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createHmac } = require('node:crypto');
const square = require('square');
const { makePaymentIntegrity } = require('../../lib/paymentIntegrity.cjs');
const { PaymentError } = require('../../lib/paymentContract.cjs');

function harness({ databaseFailure = false } = {}) {
  let accepted;
  let handler;
  const service = makePaymentIntegrity({ prisma: { squareWebhookEvent: { create: async ({ data }) => {
    if (databaseFailure) throw new Error('synthetic provider-private');
    accepted = data;
  } } }, log() {} });
  const dependencies = {
    square,
    express: { Router: () => ({ post(_path, fn) { handler = fn; } }) },
    '../lib/paymentRuntime.cjs': { service },
    '../lib/paymentContract.cjs': { PaymentError },
    '../lib/squareWebhookLog.cjs': { logSquareWebhook() {} },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../routes/squareWebhook.route.cjs'), 'utf8'), {
    require: (name) => dependencies[name], module: { exports: {} }, Buffer, global: {},
    process: { env: { SQUARE_WEBHOOK_SIGNATURE_KEY: 'synthetic-signature-key' } },
  });
  return { async invoke(event, valid = true) {
    const body = JSON.stringify(event);
    const signature = createHmac('sha256', 'synthetic-signature-key')
      .update('https://ultrawaveinteractive.com/api/webhooks/square' + body).digest('base64');
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; } };
    await handler({ body: Buffer.from(body), headers: { 'x-square-hmacsha256-signature': valid ? signature : 'invalid' } }, res);
    return { res, accepted };
  } };
}
const event = { event_id: 'event-123', type: 'payment.updated', data: { object: { payment: { id: 'payment-123', card_details: null } } } };
test('actual active Square signature verifier accepts valid signature and durable acceptance precedes 200', async () => {
  const { res, accepted } = await harness().invoke(event);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.accepted, true);
  assert.deepEqual(accepted, { id: 'event-123', eventType: 'payment.updated', squarePaymentId: 'payment-123' });
});
test('invalid signature cannot reach durable acceptance', async () => {
  const { res, accepted } = await harness().invoke(event, false);
  assert.equal(res.statusCode, 401); assert.equal(accepted, undefined);
});
test('database acceptance failure returns retryable HTTP failure', async () => {
  const { res, accepted } = await harness({ databaseFailure: true }).invoke(event);
  assert.equal(res.statusCode, 503); assert.equal(accepted, undefined);
});
test('missing payment identity is rejected; absent or malformed card structure is not required', async () => {
  const { res } = await harness().invoke({ ...event, data: {} });
  assert.equal(res.statusCode, 400);
  assert.equal((await harness().invoke(event)).res.statusCode, 200);
});
