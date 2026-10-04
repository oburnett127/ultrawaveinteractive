const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createHmac } = require('node:crypto');
const square = require('square');
const { makePaymentIntegrity } = require('../../lib/paymentIntegrity.cjs');
const { makeServiceBilling } = require('../../lib/serviceBilling.cjs');
const { PaymentError } = require('../../lib/paymentContract.cjs');
const { makeBillingReader, billingConfig } = require('../../lib/serviceBillingSquare.cjs');
const invoiceEvent = { event_id: 'evt', type: 'invoice.updated', merchant_id: 'merchant', created_at: '2026-06-01T00:00:00Z', data: { id: 'inv', object: { invoice: { id: 'inv' } } } };
function webhook(fail = false) {
  let persisted, handler;
  const prisma = { squareWebhookEvent: { async create({ data }) { if (fail) throw Error('database down'); persisted = data; } } };
  const billing = makeServiceBilling({ prisma, config: { scope: 'sandbox:merchant', merchantId: 'merchant' } });
  const service = makePaymentIntegrity({ prisma, billing });
  const deps = { square, express: { Router: () => ({ post(_path, fn) { handler = fn; } }) }, '../lib/paymentRuntime.cjs': { service }, '../lib/paymentContract.cjs': { PaymentError }, '../lib/squareWebhookLog.cjs': { logSquareWebhook() {} } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../routes/squareWebhook.route.cjs'), 'utf8'), {
    module: { exports: {} }, require: name => deps[name], Buffer, global: {}, process: { env: { SQUARE_WEBHOOK_SIGNATURE_KEY: 'synthetic' } },
  });
  return async (event = invoiceEvent, valid = true) => {
    const body = Buffer.from(JSON.stringify(event)); const signature = createHmac('sha256', 'synthetic').update('https://ultrawaveinteractive.com/api/webhooks/square' + body).digest('base64');
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ body, headers: { 'x-square-hmacsha256-signature': valid ? signature : 'invalid' } }, res);
    return { res, persisted };
  };
}
test('invoice receipt verifies original signature, persists before 200, returns 503 on DB failure', async () => {
  const accepted = await webhook()(); assert.equal(accepted.res.statusCode, 200); assert.equal(accepted.persisted.squareInvoiceId, 'inv');
  const invalid = await webhook()(invoiceEvent, false); assert.equal(invalid.res.statusCode, 401); assert.equal(invalid.persisted, undefined);
  const down = await webhook(true)(); assert.equal(down.res.statusCode, 503); assert.equal(down.persisted, undefined);
  const foreign = await webhook()({ ...invoiceEvent, merchant_id: 'other' }); assert.equal(foreign.res.statusCode, 400);
});
test('all official invoice event types enter existing durable infrastructure; subscriptions ignored', async () => {
  for (const type of require('../../lib/serviceBillingData.cjs').INVOICE_EVENTS) assert.equal((await webhook()({ ...invoiceEvent, type })).res.statusCode, 200);
  assert.equal((await webhook()({ ...invoiceEvent, type: 'subscription.updated' })).res.body.ignored, true);
});
test('installed Square SDK adapter performs only authenticated GETs with pinned version and cursor', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    const u = new URL(url); calls.push({ url: u, init });
    let payload;
    if (u.pathname === '/v2/merchants/me') payload = { merchant: { id: 'merchant' } };
    else if (u.pathname === '/v2/invoices/inv') payload = { invoice: { id: 'inv', version: 1 } };
    else if (u.pathname === '/v2/orders/order') payload = { order: { id: 'order', location_id: 'loc' } };
    else if (u.pathname === '/v2/payments/pay') payload = { payment: { id: 'pay', amount_money: { amount: 20000, currency: 'USD' } } };
    else if (u.pathname === '/v2/invoices') payload = { invoices: [{ id: 'inv' }], cursor: 'next' };
    else assert.fail(u.pathname);
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const reader = makeBillingReader({ environment: 'sandbox', merchantId: 'merchant' }, 'synthetic', fetch);
  await reader.invoice('inv'); await reader.order('order'); const p = await reader.payment('pay'); const page = await reader.list('loc', 'before');
  assert.equal(p.amountMoney.amount, 20000n); assert.equal(page.cursor, 'next'); assert.equal(calls.length, 5);
  for (const c of calls) { assert.equal(c.init.method, 'GET'); assert.equal(c.url.hostname, 'connect.squareupsandbox.com'); assert.equal(new Headers(c.init.headers).get('Square-Version'), '2026-05-20'); }
  assert.equal(calls.at(-1).url.searchParams.get('cursor'), 'before');
  assert.deepEqual(Object.keys(reader).sort(), ['invoice', 'list', 'order', 'payment']);
});
test('merchant mismatch and partial/error API response cannot establish synchronization', async () => {
  const reader = makeBillingReader({ environment: 'sandbox', merchantId: 'expected' }, 'synthetic', async () => new Response(JSON.stringify({ merchant: { id: 'wrong' } })));
  await assert.rejects(reader.invoice('inv'), /merchant mismatch/);
  assert.equal(billingConfig({}), null); assert.throws(() => billingConfig({ SERVICE_BILLING_ENABLED: 'true' }));
});
test('report routes require authenticated active admin and offer GET only', async () => {
  const middleware = [], routes = []; let calls = 0;
  const requireAuth = () => {};
  const deps = { express: { Router: () => ({ use(fn) { middleware.push(fn); }, get(path, fn) { routes.push({ path, fn }); } }) }, '../guards/requireOtpVerified.cjs': { requireAuth }, '../lib/serviceBillingRuntime.cjs': { billing: { async report() { calls++; return { value: 1n }; } } }, '../lib/operations.cjs': { trackOperation: fn => fn() } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../routes/serviceBilling.route.cjs'), 'utf8'), { module: { exports: {} }, require: n => deps[n] });
  assert.equal(middleware[0], requireAuth); assert.equal(routes.length, 2);
  for (const auth of [{ isAdmin: false, isActive: true }, { isAdmin: true, isActive: false }]) {
    const res = { setHeader() {}, status(n) { this.code = n; return this; }, json() {} };
    middleware[1]({ auth }, res, () => assert.fail('Unauthorized')); assert.equal(res.code, 403);
  }
  assert.equal(calls, 0);
});
test('billing module dependency boundary excludes financial execution, auth mutation and deployment/hosting capabilities', () => {
  const source = fs.readFileSync(require.resolve('../../lib/serviceBilling.cjs'), 'utf8');
  const imports = [...source.matchAll(/require\('([^']+)'\)/g)].map(m => m[1]);
  assert.deepEqual(imports, ['node:crypto', './paymentContract.cjs', './serviceBillingData.cjs']);
  assert.doesNotMatch(source, /(?:prisma|tx)\.(?:user|payment|paymentAttempt|paymentReceipt|blogPost|lead)\.(?:create|update|upsert|delete)/);
  assert.doesNotMatch(source, /(?:child_process|cloudflare|hosting|deployment|fetch\(|square\.payments|square\.invoices)/);
  const adapter = fs.readFileSync(require.resolve('../../lib/serviceBillingSquare.cjs'), 'utf8');
  assert.doesNotMatch(adapter, /client\.[\w.]+\.(?:create|update|cancel|refund|delete)\(/);
});
test('429 respects Retry-After across reader calls without further provider traffic', async () => {
  let calls = 0;
  const reader = makeBillingReader({ environment: 'sandbox', merchantId: 'merchant' }, 'synthetic', async url => {
    calls++;
    if (new URL(url).pathname === '/v2/merchants/me') return new Response(JSON.stringify({ merchant: { id: 'merchant' } }));
    return new Response(JSON.stringify({ errors: [{ category: 'RATE_LIMIT_ERROR', code: 'RATE_LIMITED' }] }), { status: 429, headers: { 'retry-after': '120' } });
  });
  await assert.rejects(reader.invoice('inv'), e => e.retryAfterMs > 110000);
  await assert.rejects(reader.list('loc'), e => e.retryAfterMs > 110000);
  assert.equal(calls, 2);
});
test('invoice backfill uses an independent worker lane and drains on shutdown', async () => {
  let scheduled, paymentTicks = 0, billingTicks = 0, release;
  const blocked = new Promise(r => { release = r; });
  const module = { exports: {} };
  const deps = {
    './paymentSecrets.cjs': { validatePaymentDataKey() {} }, square: { SquareClient: class {} }, './prisma.cjs': {}, './serviceBillingRuntime.cjs': { billing: {} },
    './sendReceiptEmail.cjs': {}, './providerFetch.cjs': { providerFetch() {} }, './squareWebhookLog.cjs': { logSquareWebhook() {} }, './operations.cjs': { trackOperation: fn => fn() },
    './paymentIntegrity.cjs': { makePaymentIntegrity: () => ({ async tick() { paymentTicks++; }, async tickBilling() { billingTicks++; await blocked; } }) },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../lib/paymentRuntime.cjs'), 'utf8'), { module, require: n => deps[n], process: { env: {} }, global: {}, setInterval(fn) { scheduled = fn; return { unref() {} }; }, clearInterval() {} });
  const stop = module.exports.startPaymentWorker(); await new Promise(r => setImmediate(r));
  scheduled(); await new Promise(r => setImmediate(r));
  assert.equal(paymentTicks, 2); assert.equal(billingTicks, 1);
  let stopped = false; const shutdown = stop().then(() => { stopped = true; }); await new Promise(r => setImmediate(r)); assert.equal(stopped, false);
  release(); await shutdown; assert.equal(stopped, true);
});
