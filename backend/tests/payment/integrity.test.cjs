const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { makePaymentIntegrity } = require('../../lib/paymentIntegrity.cjs');
const { parseAmount, outcome } = require('../../lib/paymentContract.cjs');
const { seal, unseal } = require('../../lib/paymentSecrets.cjs');

for (const [input, cents] of [['5', 500], ['5.01', 501], ['10000.00', 1000000], ['9999.99', 999999]]) {
  test(`amount accepted: ${input}`, () => assert.equal(parseAmount(input), cents));
}
for (const input of [[], {}, null, undefined, 500, NaN, Infinity, '5e2', '5.001', '-5', '0', '4.99', '10000.01', '9007199254740992', ' 5', '+5', '05', '.50', '5.']) {
  test(`amount rejected: ${String(input)}`, () => assert.throws(() => parseAmount(input)));
}
test('Square state contract includes unknown states without assuming success', () => {
  for (const [state, expected] of [['COMPLETED', 'COMPLETED'], ['FAILED', 'FAILED'], ['CANCELED', 'FAILED'], ['APPROVED', 'PENDING'], ['PENDING', 'PENDING'], ['NEW_PROVIDER_STATE', 'UNKNOWN']]) assert.equal(outcome(state), expected);
});

const url = process.env.PAYMENT_TEST_DATABASE_URL;
if (!url) {
  test('MySQL integration tests require an explicitly isolated PAYMENT_TEST_DATABASE_URL', { skip: true }, () => {});
} else {
  const parsed = new URL(url);
  assert.equal(parsed.pathname, '/payment_integrity_test', 'Tests may only use the disposable payment_integrity_test database');
  const prisma = new PrismaClient({ datasources: { db: { url } }, log: [] });
  test.after(() => prisma.$disconnect());
  process.env.PAYMENT_DATA_KEY = 'ab'.repeat(32);
  let sequence = 0;
  async function harness() {
    const user = await prisma.user.create({ data: { email: `payment-test-${randomUUID()}@example.test`, passwordHash: 'synthetic', name: 'Test' } });
    let offset = 1000; // Stay ahead of MySQL CURRENT_TIMESTAMP(3) rounding in this synthetic clock.
    const calls = [];
    const logs = [];
    const sends = [];
    const square = { payments: {} };
    const service = makePaymentIntegrity({ prisma, square, seal, unseal, now: () => new Date(Date.now() + offset),
      log: (...args) => logs.push(args), sendReceiptEmail: async (payload) => { sends.push(payload); return { data: { id: 'mail-test' }, error: null }; } });
    const intent = await service.createAttempt(user.id, randomUUID(), '5.00');
    const remote = { id: `square-test-${++sequence}-${randomUUID()}`, referenceId: intent.id, status: 'COMPLETED', amountMoney: { amount: 500n, currency: 'USD' }, updatedAt: new Date().toISOString() };
    square.payments.create = async (request) => { calls.push(request); return { payment: remote }; };
    square.payments.get = async () => ({ payment: remote });
    const event = (id = randomUUID()) => ({ event_id: id, type: 'payment.updated', data: { object: { payment: { id: remote.id } } } });
    return { user, intent, remote, square, service, calls, sends, logs, event,
      advance(ms = 3_600_000) { offset += ms; },
      async row() { return prisma.paymentAttempt.findUnique({ where: { id: intent.id } }); } };
  }
  test('durable local attempt and source binding precede Square; duplicate submit reuses identity', async () => {
    const h = await harness();
    h.square.payments.create = async (request) => {
      const stored = await h.row();
      assert.equal(stored.idempotencyKey, request.idempotencyKey);
      assert.equal(stored.amount, 500);
      assert.equal(stored.userId, h.user.id);
      assert.equal(unseal(stored.sourceEncrypted).sourceId, 'cnon:synthetic');
      h.calls.push(request);
      return { payment: h.remote };
    };
    const first = await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    const second = await h.service.submit(h.intent.id, h.user.id, 'cnon:different');
    assert.equal(first.state, 'COMPLETED'); assert.equal(second.state, 'COMPLETED');
    assert.equal(h.calls.length, 1);
    assert.equal(await prisma.payment.count({ where: { squarePaymentId: h.remote.id } }), 1);
  });
  test('lost response/persistence error replays identical request; never creates a fresh attempt', async () => {
    const h = await harness();
    const original = h.square.payments.create;
    h.square.payments.create = async (request) => {
      h.calls.push(request);
      // Simulate successful provider charge followed by malformed local persistence input.
      return { payment: { ...h.remote, updatedAt: 'invalid' } };
    };
    assert.equal((await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic')).state, 'UNKNOWN');
    const active = await h.service.createAttempt(h.user.id, randomUUID(), '6.00');
    assert.equal(active.id, h.intent.id);
    h.advance(); h.square.payments.create = original;
    await h.service.processAttempt(h.intent.id);
    assert.equal(h.calls.length, 2);
    assert.deepEqual(h.calls[0], h.calls[1]);
    assert.equal((await h.row()).state, 'COMPLETED');
  });
  test('status polling never reconciles or mutates an uncertain payment', async () => {
    const h = await harness();
    h.square.payments.create = async () => { h.calls.push('timeout'); throw new Error('timeout'); };
    await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    h.advance(); const before = await h.row();
    assert.equal((await h.service.status(h.intent.id, h.user.id)).state, 'UNKNOWN');
    assert.deepEqual(await h.row(), before); assert.equal(h.calls.length, 1);
    await h.service.processAttempt(h.intent.id); assert.equal(h.calls.length, 2);
  });
  test('foreign user cannot read or submit an attempt', async () => {
    const h = await harness();
    await assert.rejects(h.service.status(h.intent.id, h.user.id + 999999), { status: 404 });
    await assert.rejects(h.service.submit(h.intent.id, h.user.id + 999999, 'cnon:synthetic'), { status: 404 });
    assert.equal(h.calls.length, 0);
  });
  test('same client intent and concurrent different intents converge on one active attempt', async () => {
    const h = await harness();
    const rows = await Promise.all(Array.from({ length: 4 }, () => h.service.createAttempt(h.user.id, randomUUID(), '5')));
    assert.ok(rows.every((row) => row.id === h.intent.id));
  });
  for (const state of ['PENDING', 'APPROVED', 'FAILED', 'CANCELED', 'NEW_PROVIDER_STATE']) {
    test(`Square ${state} persists with correct public outcome`, async () => {
      const h = await harness(); h.remote.status = state;
      assert.equal((await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic')).state, outcome(state));
      const payment = await prisma.payment.findUnique({ where: { squarePaymentId: h.remote.id } });
      assert.equal(payment.status, state); assert.equal(payment.receiptSent, false);
    });
  }
  test('explicit first-call card decline is final; network timeout remains unknown', async () => {
    const h = await harness();
    h.square.payments.create = async () => { throw Object.assign(new Error('private-provider-data'), { statusCode: 400, errors: [{ code: 'CARD_DECLINED' }] }); };
    assert.equal((await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic')).state, 'FAILED');
    const unknown = await harness();
    unknown.square.payments.create = async () => { throw new Error('timeout'); };
    assert.equal((await unknown.service.submit(unknown.intent.id, unknown.user.id, 'cnon:synthetic')).state, 'UNKNOWN');
  });
  test('duplicate and concurrent webhook delivery create one durable event and one processing claim', async () => {
    const h = await harness(); const e = h.event();
    await Promise.all([h.service.acceptEvent(e), h.service.acceptEvent(e)]);
    assert.equal(await prisma.squareWebhookEvent.count({ where: { id: e.event_id } }), 1);
    let gets = 0;
    h.square.payments.get = async () => { gets++; await new Promise((r) => setTimeout(r, 30)); return { payment: h.remote }; };
    await Promise.all([h.service.processEvent(e.event_id), h.service.processEvent(e.event_id)]);
    assert.equal(gets, 1);
    assert.equal((await prisma.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'PROCESSED');
    await h.service.processEvent(e.event_id); assert.equal(gets, 1);
  });
  test('webhook before local Payment creation matches the durable attempt reference', async () => {
    const h = await harness(); const e = h.event();
    await h.service.acceptEvent(e); await h.service.processEvent(e.event_id);
    assert.equal((await h.row()).state, 'COMPLETED');
    assert.equal(await prisma.payment.count({ where: { squarePaymentId: h.remote.id } }), 1);
  });
  test('unmatched payment remains retryable; duplicate delivery recovers after matching becomes available', async () => {
    const h = await harness(); const reference = h.remote.referenceId; h.remote.referenceId = 'not-known'; const e = h.event();
    await h.service.acceptEvent(e); await h.service.processEvent(e.event_id);
    assert.equal((await prisma.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'RETRYABLE');
    h.remote.referenceId = reference; h.advance();
    await h.service.acceptEvent(e); await h.service.processEvent(e.event_id);
    assert.equal((await prisma.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'PROCESSED');
  });
  test('DB transaction failure rolls back payment/event processing and retry recovers', async () => {
    const h = await harness(); const e = h.event();
    await h.service.acceptEvent(e);
    const bad = makePaymentIntegrity({ prisma, square: h.square, seal: () => { throw new Error('simulated receipt write prerequisite failure'); }, unseal, log: () => {} });
    await bad.processEvent(e.event_id);
    assert.equal(await prisma.payment.count({ where: { squarePaymentId: h.remote.id } }), 0);
    assert.equal((await prisma.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'RETRYABLE');
    h.advance(); await h.service.processEvent(e.event_id);
    assert.equal((await h.row()).state, 'COMPLETED');
  });
  test('older Square snapshot cannot overwrite a newer completed state; missing card structure is safe', async () => {
    const h = await harness(); await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    h.remote.status = 'PENDING'; h.remote.updatedAt = new Date(Date.now() - 60_000).toISOString(); h.remote.cardDetails = { card: null };
    const e = h.event(); await h.service.acceptEvent(e); await h.service.processEvent(e.event_id);
    assert.equal((await prisma.payment.findUnique({ where: { squarePaymentId: h.remote.id } })).status, 'COMPLETED');
    assert.equal((await h.row()).state, 'COMPLETED');
  });
  test('concurrent different completion events produce one logical receipt', async () => {
    const h = await harness(); const events = [h.event(), h.event()];
    for (const e of events) await h.service.acceptEvent(e);
    await Promise.all(events.map((e) => h.service.processEvent(e.event_id)));
    h.advance(); for (const e of events) await h.service.processEvent(e.event_id);
    const payment = await prisma.payment.findUnique({ where: { squarePaymentId: h.remote.id } });
    assert.equal(await prisma.paymentReceipt.count({ where: { paymentId: payment.id } }), 1);
    const receipt = await prisma.paymentReceipt.findUnique({ where: { paymentId: payment.id } });
    await Promise.all([h.service.processReceipt(receipt.id), h.service.processReceipt(receipt.id)]);
    assert.equal(h.sends.length, 1);
    assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).receiptSent, true);
  });
  test('provider rejection remains retryable and does not mark receipt sent', async () => {
    const h = await harness(); await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    const payment = await prisma.payment.findUnique({ where: { squarePaymentId: h.remote.id } });
    const receipt = await prisma.paymentReceipt.findUnique({ where: { paymentId: payment.id } });
    const rejection = makePaymentIntegrity({ prisma, square: h.square, seal, unseal,
      sendReceiptEmail: async () => ({ data: null, error: { message: 'private-email@example.test' } }), log: () => {} });
    await rejection.processReceipt(receipt.id);
    assert.equal((await prisma.paymentReceipt.findUnique({ where: { id: receipt.id } })).state, 'RETRYABLE');
    assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).receiptSent, false);
    h.advance(); await h.service.processReceipt(receipt.id);
    assert.equal(h.sends[0].idempotencyKey, `payment-receipt/${receipt.id}`);
  });
  test('expired processing claims recover; receipt dedup expiry requires review instead of resending', async () => {
    const h = await harness(); await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    const payment = await prisma.payment.findUnique({ where: { squarePaymentId: h.remote.id } });
    const receipt = await prisma.paymentReceipt.findUnique({ where: { paymentId: payment.id } });
    await prisma.paymentReceipt.update({ where: { id: receipt.id }, data: { state: 'PROCESSING', leaseToken: randomUUID(), leaseUntil: new Date(0), firstSendAt: new Date(Date.now() - 24 * 3600_000) } });
    await h.service.processReceipt(receipt.id);
    assert.equal((await prisma.paymentReceipt.findUnique({ where: { id: receipt.id } })).state, 'REVIEW');
    assert.equal(h.sends.length, 0);
  });
  test('corrupted/unmatchable events have bounded retries and safe operational visibility', async () => {
    const h = await harness(); h.remote.referenceId = 'unknown'; const e = h.event(); await h.service.acceptEvent(e);
    await prisma.squareWebhookEvent.update({ where: { id: e.event_id }, data: { tries: 19 } });
    await h.service.processEvent(e.event_id);
    assert.equal((await prisma.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'REVIEW');
    assert.match(JSON.stringify(h.logs), /manual review/);
    assert.doesNotMatch(JSON.stringify(h.logs), /passwordHash|sourceEncrypted|cnon:|@example/);
  });
  test('receipt crash after provider acceptance retries identical payload/key within dedup window', async () => {
    const h = await harness(); await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    const payment = await prisma.payment.findUnique({ where: { squarePaymentId: h.remote.id } });
    const receipt = await prisma.paymentReceipt.findUnique({ where: { paymentId: payment.id } });
    const providerCalls = [];
    const failingClient = new Proxy(prisma, { get(target, property) {
      if (property === '$transaction') return async () => { throw new Error('DB unavailable after email success'); };
      return target[property];
    } });
    const crashed = makePaymentIntegrity({ prisma: failingClient, square: h.square, seal, unseal, log: () => {},
      sendReceiptEmail: async (payload) => { providerCalls.push(payload); return { data: { id: 'same-email' } }; } });
    await crashed.processReceipt(receipt.id);
    assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).receiptSent, false);
    h.advance(); await h.service.processReceipt(receipt.id);
    assert.deepEqual(providerCalls[0], h.sends[0]);
  });
  test('actual database failure after Square success preserves source/key for exact replay', async () => {
    const h = await harness();
    let transactions = 0;
    const failingClient = new Proxy(prisma, { get(target, property) {
      if (property === '$transaction') return (...args) => {
        transactions++;
        if (transactions === 2) throw new Error('DB lost after Square success');
        return target.$transaction(...args);
      };
      return target[property];
    } });
    const service = makePaymentIntegrity({ prisma: failingClient, square: h.square, seal, unseal, log: () => {} });
    await service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    assert.equal((await h.row()).state, 'UNKNOWN');
    assert.equal(await prisma.payment.count({ where: { squarePaymentId: h.remote.id } }), 0);
    h.advance(); await h.service.processAttempt(h.intent.id);
    assert.deepEqual(h.calls[0], h.calls[1]);
    assert.equal((await h.row()).state, 'COMPLETED');
  });
  test('concurrent submissions share a claim and only call Square once', async () => {
    const h = await harness();
    const original = h.square.payments.create;
    h.square.payments.create = async (request) => { await new Promise((r) => setTimeout(r, 30)); return original(request); };
    await Promise.all([h.service.submit(h.intent.id, h.user.id, 'cnon:first'), h.service.submit(h.intent.id, h.user.id, 'cnon:second')]);
    assert.equal(h.calls.length, 1);
    assert.equal(await prisma.payment.count({ where: { squarePaymentId: h.remote.id } }), 1);
  });
  test('stale webhook payload is reconciled against current Square state', async () => {
    const h = await harness(); const e = h.event();
    e.data.object.payment.status = 'PENDING'; e.data.object.payment.updated_at = '2020-01-01T00:00:00Z';
    await h.service.acceptEvent(e); await h.service.processEvent(e.event_id);
    assert.equal((await h.row()).state, 'COMPLETED');
  });
  test('expired event processing lease can be recovered by duplicate delivery', async () => {
    const h = await harness(); const e = h.event(); await h.service.acceptEvent(e);
    await prisma.squareWebhookEvent.update({ where: { id: e.event_id }, data: { state: 'PROCESSING', leaseToken: randomUUID(), leaseUntil: new Date(0) } });
    await h.service.acceptEvent(e); await h.service.processEvent(e.event_id);
    assert.equal((await prisma.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'PROCESSED');
  });

  test('cancel is allowed only before submission and cannot release an unknown charge', async () => {
    const h = await harness();
    assert.equal((await h.service.cancelReady(h.intent.id, h.user.id)).state, 'FAILED');
    const pending = await harness(); pending.square.payments.create = async () => { throw new Error('timeout'); };
    await pending.service.submit(pending.intent.id, pending.user.id, 'cnon:synthetic');
    await assert.rejects(pending.service.cancelReady(pending.intent.id, pending.user.id), { status: 409 });
    assert.equal((await pending.row()).activeUserId, pending.user.id);
  });
  test('uncertain attempts beyond replay window never issue another create request', async () => {
    const h = await harness(); h.square.payments.create = async () => { h.calls.push('timeout'); throw new Error('timeout'); };
    await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    h.advance(24 * 3600_000); await h.service.processAttempt(h.intent.id);
    assert.equal(h.calls.length, 1); assert.equal((await h.row()).state, 'REVIEW');
    assert.equal((await h.row()).activeUserId, h.user.id);
  });

  test('replaying creation after completion returns the original attempt, not a new charge identity', async () => {
    const h = await harness(); const original = await h.row();
    await h.service.submit(h.intent.id, h.user.id, 'cnon:synthetic');
    const replay = await h.service.createAttempt(h.user.id, original.clientRequestId, '5.00');
    assert.equal(replay.id, original.id); assert.equal(replay.state, 'COMPLETED');
    await assert.rejects(h.service.createAttempt(h.user.id, original.clientRequestId, '6.00'), { status: 409 });
  });

}
