const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { makeServiceBilling } = require('../../lib/serviceBilling.cjs');
const { makePaymentIntegrity } = require('../../lib/paymentIntegrity.cjs');
const url = process.env.PAYMENT_TEST_DATABASE_URL;
const m = amount => ({ amount: BigInt(amount), currency: 'USD' });
if (!url) test('billing database tests require disposable MySQL', { skip: true }, () => {});
else test('billing tracking with real MySQL constraints, transactions and leases', { timeout: 120000 }, async t => {
  const parsed = new URL(url);
  assert.equal(parsed.hostname, 'localhost'); assert.equal(parsed.pathname, '/payment_integrity_test'); assert.equal(parsed.searchParams.get('socket'), '/tmp/commit4-mysql/mysql.sock');
  const admin = new PrismaClient({ datasourceUrl: url }), database = `billing_test_${randomUUID().replaceAll('-', '')}`;
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`); parsed.pathname = '/' + database;
  const migrated = spawnSync(process.execPath, [path.resolve(__dirname, '../../scripts/migrate-deploy.cjs')], { env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: parsed.href }, encoding: 'utf8' });
  assert.equal(migrated.status, 0, migrated.stderr);
  const db = new PrismaClient({ datasourceUrl: parsed.href });
  t.after(async () => { await db.$disconnect(); await admin.$executeRawUnsafe(`DROP DATABASE ${database}`); await admin.$disconnect(); });
  async function fixture() {
    const merchantId = randomUUID(), config = { scope: `sandbox:${merchantId}`, merchantId, locations: ['loc'], staleMs: 36 * 3600000 };
    const operator = await db.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'synthetic', isAdmin: true } });
    const customer = await db.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'synthetic', name: 'Customer' } });
    const invoices = new Map(), orders = new Map(), payments = new Map(), reads = [];
    let time = new Date(Date.now() + 1000);
    const reader = {
      async invoice(id) { reads.push(['invoice', id]); if (!invoices.has(id)) throw Object.assign(Error('Missing'), { statusCode: 404 }); return structuredClone(invoices.get(id)); },
      async order(id) { reads.push(['order', id]); return structuredClone(orders.get(id)); },
      async payment(id) { reads.push(['payment', id]); return structuredClone(payments.get(id)); },
      async list(location, cursor) { reads.push(['list', location, cursor]); return { invoices: [...invoices.values()], cursor: null }; },
    };
    const service = makeServiceBilling({ prisma: db, reader, config, now: () => time });
    const ref = randomUUID().replaceAll('-', '').toUpperCase();
    const data = { customerId: customer.id, squareCustomerId: 'sq-customer', squareLocationId: 'loc', internalAgreementReference: ref,
      serviceName: 'Hosting', currency: 'USD', monthlyAmountCents: '20000', billingStartDate: '2026-01-01', expectationTimezone: 'America/Chicago', expectedInvoiceBy: '2026-01-01' };
    const agreement = await service.register(operator.id, data);
    function invoice(id, { status = 'UNPAID', completed = 0, dueDate = '2026-03-01', title = `[UW:${ref}]`, version = 1, createdAt = '2026-03-01T12:00:00Z' } = {}) {
      invoices.set(id, { id, version, locationId: 'loc', orderId: `order-${id}`, title, status, timezone: 'America/Chicago', createdAt,
        primaryRecipient: { customerId: 'sq-customer' }, paymentRequests: [{ uid: 'r', dueDate, computedAmountMoney: m(20000), totalCompletedAmountMoney: m(completed) }] });
      orders.set(`order-${id}`, { id: `order-${id}`, locationId: 'loc', totalMoney: m(20000), tenders: completed ? [{ paymentId: `pay-${id}` }] : [] });
      if (completed) payments.set(`pay-${id}`, { id: `pay-${id}`, orderId: `order-${id}`, locationId: 'loc', customerId: 'different', status: 'COMPLETED', amountMoney: m(completed), updatedAt: time.toISOString() });
    }
    const event = (id, type = 'invoice.updated', eventId = randomUUID()) => ({ event_id: eventId, type, merchant_id: merchantId, created_at: time.toISOString(), data: { id, object: { invoice: { id } } } });
    return { db, service, reader, config, operator, customer, data, agreement, invoice, invoices, orders, payments, event, reads, advance(ms) { time = new Date(+time + ms); }, now: () => time };
  }
  await t.test('relationships, identity uniqueness, upserts, multiple agreements/months and manual ending', async () => {
    const f = await fixture();
    await f.service.register(f.operator.id, { ...f.data, internalAgreementReference: randomUUID().replaceAll('-', '').toUpperCase(), serviceName: 'Second website' });
    await assert.rejects(f.service.register(f.operator.id, f.data), { code: 'P2002' });
    await assert.rejects(db.user.delete({ where: { id: f.customer.id } }), { code: 'P2003' });
    f.invoice('march'); f.invoice('april', { dueDate: '2026-04-01' }); f.invoice('may', { status: 'PAID', completed: 20000 });
    for (let n = 0; n < 2; n++) for (const id of ['march', 'april', 'may']) await f.service.syncInvoice(id);
    assert.equal(await db.serviceInvoice.count({ where: { scope: f.config.scope } }), 3);
    assert.equal(await db.serviceInvoicePayment.count({ where: { scope: f.config.scope } }), 1);
    const report = await f.service.report(f.operator.id, true);
    assert.equal(report.customers[0].balances[0].overdueAmountCents, 40000n); assert.equal(report.customers[0].overdueInvoiceCount, 2); assert.equal(report.customers[0].activeAgreements, 2);
    await f.service.endAgreement(f.operator.id, f.agreement.id, 'Ended in Dashboard');
    const ended = await f.service.report(f.operator.id, true);
    assert.equal(ended.customers[0].balances[0].overdueAmountCents, 40000n); assert.equal(ended.customers[0].activeAgreements, 1);
    assert.equal(await db.serviceInvoicePayment.count({ where: { scope: f.config.scope } }), 1);
  });
  await t.test('durable duplicate events, failed-charge history and out-of-order late success', async () => {
    const f = await fixture(); f.invoice('inv');
    const failed = f.event('inv', 'invoice.scheduled_charge_failed');
    const integrity = makePaymentIntegrity({ prisma: db, billing: f.service, now: f.now, log() {}, square: { payments: { create() { assert.fail('Must not charge'); }, get() { assert.fail('Invoice must not use one-time ledger'); } } } });
    await integrity.acceptEvent(failed); await integrity.acceptEvent(failed);
    assert.equal(await db.squareWebhookEvent.count({ where: { id: failed.event_id } }), 1);
    await integrity.processEvent(failed.event_id);
    assert.equal((await f.service.report(f.operator.id)).customers[0].agreements[0].invoices[0].failedCharges.length, 1);
    f.invoice('inv', { status: 'PAID', completed: 20000, version: 2 });
    const updated = f.event('inv'); await integrity.acceptEvent(updated); await integrity.processEvent(updated.event_id);
    const old = f.event('inv'); await integrity.acceptEvent(old); await integrity.processEvent(old.event_id);
    let row = await db.serviceInvoice.findUnique({ where: { scope_squareInvoiceId: { scope: f.config.scope, squareInvoiceId: 'inv' } } });
    assert.equal(row.squareInvoiceStatus, 'PAID');
    f.invoice('inv', { version: 1 }); await assert.rejects(f.service.syncInvoice('inv'));
    row = await db.serviceInvoice.findUnique({ where: { id: row.id } }); assert.equal(row.squareInvoiceVersion, 2); assert.equal(row.outstandingAmountCents, 0n);
  });
  await t.test('interrupted processing is reclaimed; Square outage retries without losing event', async () => {
    const f = await fixture(); f.invoice('inv'); const e = f.event('inv'); await f.service.acceptEvent(e);
    await db.squareWebhookEvent.update({ where: { id: e.event_id }, data: { state: 'PROCESSING', leaseToken: randomUUID(), leaseUntil: new Date(+f.now() - 1) } });
    const original = f.reader.invoice; f.reader.invoice = async () => { throw Error('Temporary failure'); };
    const integrity = makePaymentIntegrity({ prisma: db, billing: f.service, now: f.now, log() {} });
    await integrity.processEvent(e.event_id);
    assert.equal((await db.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'RETRYABLE');
    f.reader.invoice = original; f.advance(60000); await integrity.processEvent(e.event_id);
    assert.equal((await db.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'PROCESSED');
  });
  await t.test('unmatched and ambiguous invoices stay outside balances; manual association verifies recipient', async () => {
    const f = await fixture(); f.invoice('unmatched', { title: 'One time invoice' }); f.invoice('ambiguous', { title: `[UW:${f.data.internalAgreementReference}] [UW:ANOTHER]` });
    await f.service.syncInvoice('unmatched'); await f.service.syncInvoice('ambiguous');
    let r = await f.service.report(f.operator.id); assert.equal(r.unmatchedInvoices.length, 2); assert.equal(r.customers[0].balances.length, 0);
    const row = r.unmatchedInvoices[0]; await f.service.associate(f.operator.id, row.id, f.agreement.id); await f.service.syncInvoice(row.squareInvoiceId);
    r = await f.service.report(f.operator.id); assert.equal(r.customers[0].balances[0].overdueAmountCents, 20000n);
    await db.serviceInvoice.update({ where: { id: row.id }, data: { squareCustomerId: 'wrong' } });
    await assert.rejects(f.service.associate(f.operator.id, row.id, f.agreement.id));
  });
  await t.test('pagination checkpoint survives incomplete page, restarts and repeated reconciliation', async () => {
    const f = await fixture(); f.invoice('first'); f.invoice('second');
    let fail = true;
    f.reader.list = async (_location, cursor) => {
      if (!cursor) return { invoices: [f.invoices.get('first')], cursor: 'page2' };
      if (fail) throw Error('429');
      return { invoices: [f.invoices.get('second')], cursor: null };
    };
    await f.service.tick(); let sync = await db.serviceBillingSync.findFirst({ where: { scope: f.config.scope } });
    assert.equal(sync.cursor, 'page2'); assert.equal(sync.lastCompletedAt, null);
    f.advance(16000); await f.service.tick(); sync = await db.serviceBillingSync.findUnique({ where: { id: sync.id } });
    assert.equal(sync.cursor, 'page2'); assert.equal(sync.lastCompletedAt, null); assert.equal(sync.lastError, 'SCAN_INCOMPLETE');
    fail = false; f.advance(60000); await f.service.tick(); sync = await db.serviceBillingSync.findUnique({ where: { id: sync.id } });
    assert.equal(sync.cursor, null); assert.ok(sync.lastCompletedAt);
    await f.service.requestReconciliation(f.operator.id); await f.service.tick(); f.advance(16000); await f.service.tick();
    assert.equal(await db.serviceInvoice.count({ where: { scope: f.config.scope } }), 2);
  });
  await t.test('concurrent sync is fenced; lease takeover prevents delayed snapshot writes', async () => {
    const f = await fixture(); f.invoice('inv');
    const original = f.reader.invoice; let release, started;
    const ready = new Promise(r => { started = r; }); const hold = new Promise(r => { release = r; }); let first = true;
    f.reader.invoice = async id => { const value = await original(id); if (first) { first = false; started(); await hold; } return value; };
    const old = f.service.syncInvoice('inv'); await ready;
    await assert.rejects(f.service.syncInvoice('inv'), /busy/);
    f.advance(121000); f.invoice('inv', { version: 2, status: 'PAID', completed: 20000 }); await f.service.syncInvoice('inv'); release();
    await assert.rejects(old);
    const row = await db.serviceInvoice.findFirst({ where: { scope: f.config.scope } }); assert.equal(row.squareInvoiceVersion, 2); assert.equal(row.squareInvoiceStatus, 'PAID');
  });
  await t.test('refund, partial and pending payments, multiple payments, canceled/deleted invoices', async () => {
    const f = await fixture(); f.invoice('partial', { status: 'PARTIALLY_PAID', completed: 5000 }); await f.service.syncInvoice('partial');
    let r = await f.service.report(f.operator.id); assert.equal(r.customers[0].balances[0].overdueAmountCents, 15000n);
    f.invoices.get('partial').version++; f.invoices.get('partial').paymentRequests[0].totalCompletedAmountMoney = m(20000); f.invoices.get('partial').status = 'PAID';
    f.orders.get('order-partial').tenders.push({ paymentId: 'pay2' }); f.payments.set('pay2', { id: 'pay2', orderId: 'order-partial', locationId: 'loc', status: 'COMPLETED', amountMoney: m(15000), updatedAt: f.now().toISOString() });
    await f.service.syncInvoice('partial'); assert.equal(await db.serviceInvoicePayment.count({ where: { scope: f.config.scope } }), 2);
    f.advance(1000); f.payments.get('pay2').updatedAt = f.now().toISOString(); f.payments.get('pay2').refundedMoney = m(1000); f.invoices.get('partial').status = 'PARTIALLY_REFUNDED'; f.invoices.get('partial').version++;
    await f.service.syncInvoice('partial'); r = await f.service.report(f.operator.id); assert.equal(r.customers[0].agreements[0].invoices[0].outstandingAmountCents, null);
    f.invoice('pending', { status: 'PAYMENT_PENDING' }); f.orders.get('order-pending').tenders = [{ paymentId: 'pending-pay' }];
    f.payments.set('pending-pay', { id: 'pending-pay', orderId: 'order-pending', locationId: 'loc', status: 'PENDING', amountMoney: m(20000), updatedAt: f.now().toISOString() }); await f.service.syncInvoice('pending');
    f.invoice('canceled', { status: 'CANCELED' }); await f.service.syncInvoice('canceled');
    await f.service.syncInvoice('deleted', { eventType: 'invoice.deleted' });
    const deleted = await db.serviceInvoice.findFirst({ where: { scope: f.config.scope, squareInvoiceId: 'deleted' } }); assert.equal(deleted.squareInvoiceStatus, 'DELETED');
    assert.equal((await db.serviceBillingAgreement.findUnique({ where: { id: f.agreement.id } })).locallyRecordedStatus, 'ACTIVE');
  });
  await t.test('missing expected invoice and stale synchronization are warnings without fabricated invoices', async () => {
    const f = await fixture(); await f.service.tick();
    const r = await f.service.report(f.operator.id); assert.equal(r.customers[0].agreements[0].missingExpectedInvoice, true); assert.equal(r.customers[0].balances.length, 0);
    assert.equal(await db.serviceInvoice.count({ where: { scope: f.config.scope } }), 0);
    f.advance(37 * 3600000); assert.equal((await f.service.report(f.operator.id)).customers[0].agreements[0].synchronizationWarning, true);
  });
  await t.test('webhook delivery racing a scan retries independently and converges', async () => {
    const f = await fixture(); f.invoice('race'); const e = f.event('race'); await f.service.acceptEvent(e);
    let release, started, first = true;
    const ready = new Promise(r => { started = r; }), hold = new Promise(r => { release = r; }), original = f.reader.invoice;
    f.reader.invoice = async id => { if (first) { first = false; started(); await hold; } return original(id); };
    const scan = f.service.tick(); await ready;
    const integrity = makePaymentIntegrity({ prisma: db, billing: f.service, now: f.now, log() {} });
    await integrity.processEvent(e.event_id);
    assert.equal((await db.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'RETRYABLE');
    release(); await scan; f.advance(60000); await integrity.processEvent(e.event_id);
    assert.equal((await db.squareWebhookEvent.findUnique({ where: { id: e.event_id } })).state, 'PROCESSED');
    assert.equal(await db.serviceInvoice.count({ where: { scope: f.config.scope } }), 1);
  });
  await t.test('scoped case-sensitive invoice/payment identities and additive event columns', async () => {
    const f = await fixture(); f.invoice('CaseID', { status: 'PAID', completed: 20000 }); f.invoice('caseid');
    await f.service.syncInvoice('CaseID'); await f.service.syncInvoice('caseid');
    assert.equal(await db.serviceInvoice.count({ where: { scope: f.config.scope } }), 2);
    const payment = await db.serviceInvoicePayment.findFirst({ where: { scope: f.config.scope } });
    await assert.rejects(db.serviceInvoicePayment.create({ data: { ...payment, id: randomUUID() } }), { code: 'P2002' });
    const invoice = await db.serviceInvoice.findFirst({ where: { scope: f.config.scope } });
    await assert.rejects(db.serviceInvoice.create({ data: { scope: invoice.scope, squareInvoiceId: invoice.squareInvoiceId } }), { code: 'P2002' });
    const legacy = await db.squareWebhookEvent.create({ data: { id: randomUUID(), squarePaymentId: 'legacy-payment', eventType: 'payment.updated' } });
    assert.equal(legacy.squareInvoiceId, null); assert.equal(legacy.billingScope, null); assert.equal(legacy.squarePaymentId, 'legacy-payment');
  });
  await t.test('administrator restriction and critical service/payment isolation', async () => {
    const f = await fixture(); const before = await db.user.findUnique({ where: { id: f.customer.id } });
    const counts = await Promise.all([db.payment.count(), db.paymentAttempt.count(), db.paymentReceipt.count(), db.blogPost.count(), db.lead.count()]);
    await assert.rejects(f.service.report(f.customer.id), { status: 403 }); await assert.rejects(f.service.endAgreement(f.customer.id, f.agreement.id, 'bad'), { status: 403 });
    f.invoice('overdue'); await f.service.syncInvoice('overdue'); await f.service.tick(); await f.service.report(f.operator.id);
    assert.deepEqual(await db.user.findUnique({ where: { id: f.customer.id } }), before);
    assert.deepEqual(await Promise.all([db.payment.count(), db.paymentAttempt.count(), db.paymentReceipt.count(), db.blogPost.count(), db.lead.count()]), counts);
    assert.equal((await db.serviceBillingAgreement.findUnique({ where: { id: f.agreement.id } })).locallyRecordedStatus, 'ACTIVE');
    assert.ok(f.reads.every(([method]) => ['invoice', 'order', 'payment', 'list'].includes(method)));
  });
});
