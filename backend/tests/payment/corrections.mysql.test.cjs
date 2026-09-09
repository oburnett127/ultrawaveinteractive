const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { makePaymentIntegrity } = require('../../lib/paymentIntegrity.cjs');
const { seal, unseal } = require('../../lib/paymentSecrets.cjs');
const { buildReceiptPayload } = require('../../lib/paymentReceiptPayload.cjs');
const url = process.env.PAYMENT_TEST_DATABASE_URL;
if (!url) {
  test('correction regressions require disposable MySQL', { skip: true }, () => {});
} else {
  assert.equal(new URL(url).pathname, '/payment_integrity_test');
  const prisma = new PrismaClient({ datasources: { db: { url } }, log: [] });
  process.env.PAYMENT_DATA_KEY = 'ab'.repeat(32);
  test.after(() => prisma.$disconnect());
  function gate() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
  async function fixture(status = 'PENDING') {
    const user = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'synthetic', name: 'Test' } });
    const admin = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'synthetic', isAdmin: true } });
    let time = new Date(Date.now() + 1000);
    const remote = { id: `sq-${randomUUID()}`, status, updatedAt: time.toISOString(), amountMoney: { amount: 500n, currency: 'USD' } };
    const calls = [];
    const square = { payments: { create: async request => { calls.push(request); return { payment: structuredClone(remote) }; }, get: async () => ({ payment: structuredClone(remote) }) } };
    const sends = [];
    const options = { prisma, square, now: () => time, seal, unseal, log() {}, sendReceiptEmail: async request => { sends.push(request); return { data: { id: 'synthetic-mail' } }; } };
    const service = makePaymentIntegrity(options);
    const attempt = await service.createAttempt(user.id, randomUUID(), '5.00');
    remote.referenceId = attempt.id;
    await service.submit(attempt.id, user.id, 'cnon:synthetic');
    return { user, admin, remote, calls, sends, options, service, attempt,
      advance(ms = 31000) { time = new Date(+time + ms); },
      async row() { return prisma.paymentAttempt.findUnique({ where: { id: attempt.id } }); },
      async payment() { return prisma.payment.findUnique({ where: { squarePaymentId: remote.id } }); },
      async receipt() { return prisma.paymentReceipt.findUnique({ where: { paymentId: (await this.payment()).id } }); },
      async event() { const e = { event_id: randomUUID(), type: 'payment.updated', data: { object: { payment: { id: remote.id } } } }; await service.acceptEvent(e); return e.event_id; }
    };
  }
  for (const newerFirst of [true, false]) {
    test(`MySQL REPEATABLE READ different-event snapshot race; newer commits first=${newerFirst}`, async () => {
      const h = await fixture();
      const t0 = +new Date(h.remote.updatedAt);
      const t1 = new Date(t0 + 1).toISOString(), t2 = new Date(t0 + 2).toISOString();
      const paused = gate(), resume = gate();
      const client = new Proxy(prisma, { get(target, prop) {
        if (prop !== '$transaction') return target[prop];
        return (fn) => target.$transaction(async tx => {
          const wrapped = new Proxy(tx, { get(t, p) {
            if (p !== 'squareWebhookEvent') return t[p];
            return new Proxy(t[p], { get(model, operation) {
              if (operation !== 'findUnique') return model[operation];
              return async args => { const row = await model.findUnique(args); paused.resolve(); await resume.promise; return row; };
            } });
          } });
          return fn(wrapped);
        }, { isolationLevel: 'RepeatableRead', timeout: 10000 });
      } });
      const bRemote = { ...h.remote, status: newerFirst ? 'PENDING' : 'COMPLETED', updatedAt: newerFirst ? t1 : t2 };
      const b = makePaymentIntegrity({ ...h.options, prisma: client, square: { payments: { get: async () => ({ payment: bRemote }) } } });
      const bWork = b.processEvent(await h.event());
      await paused.promise; // An ordinary event read has established B's old DB snapshot.
      h.remote.status = newerFirst ? 'COMPLETED' : 'PENDING'; h.remote.updatedAt = newerFirst ? t2 : t1;
      await h.service.processEvent(await h.event());
      resume.resolve(); await bWork;
      assert.equal((await h.payment()).status, 'COMPLETED');
      assert.equal((await h.payment()).squareUpdatedAt.toISOString(), t2);
      assert.equal((await h.row()).activeUserId, null);
      assert.equal((await h.row()).state, 'COMPLETED');
    });
  }
  test('MySQL equal timestamp differing status fails without changing payment or active slot', async () => {
    const h = await fixture(); h.remote.status = 'COMPLETED';
    const event = await h.event(); await h.service.processEvent(event);
    assert.equal((await h.payment()).status, 'PENDING');
    assert.equal((await h.row()).activeUserId, h.user.id);
    assert.equal((await prisma.squareWebhookEvent.findUnique({ where: { id: event } })).state, 'RETRYABLE');
  });
  test('MySQL equal timestamp same status is idempotent and conflicting terminal update is rejected', async () => {
    const h = await fixture('COMPLETED');
    await h.service.processEvent(await h.event());
    h.remote.status = 'FAILED'; h.remote.updatedAt = new Date(+new Date(h.remote.updatedAt) + 1).toISOString();
    await h.service.processEvent(await h.event());
    assert.equal((await h.payment()).status, 'COMPLETED'); assert.equal((await h.row()).activeUserId, null);
  });
  for (const scenario of ['after-25-hours', 'inside-window', 'B-still-sending']) {
    test(`MySQL stale receipt sender never dispatches after lease replacement: ${scenario}`, async () => {
      const h = await fixture('COMPLETED'), receipt = await h.receipt();
      const paused = gate(), resume = gate(), bSending = gate(), bResume = gate();
      let pausedOnce = false, aSends = 0;
      const receiptModel = new Proxy(prisma.paymentReceipt, { get(target, prop) {
        if (prop !== 'updateMany') return target[prop];
        return async args => {
          const result = await target.updateMany(args);
          if (args.data.firstSendAt && !pausedOnce) { pausedOnce = true; paused.resolve(); await resume.promise; }
          return result;
        };
      } });
      const client = new Proxy(prisma, { get(target, prop) { return prop === 'paymentReceipt' ? receiptModel : target[prop]; } });
      const a = makePaymentIntegrity({ ...h.options, prisma: client, sendReceiptEmail: async () => { aSends++; return { data: { id: 'bad' } }; } });
      const aWork = a.processReceipt(receipt.id); await paused.promise;
      h.advance(121000);
      const b = makePaymentIntegrity({ ...h.options, sendReceiptEmail: async request => {
        h.sends.push(request); bSending.resolve(); if (scenario === 'B-still-sending') await bResume.promise;
        return { data: { id: 'b-mail' } };
      } });
      const bWork = b.processReceipt(receipt.id); await bSending.promise;
      if (scenario !== 'B-still-sending') await bWork;
      if (scenario === 'after-25-hours') h.advance(25 * 3600000);
      resume.resolve(); await aWork;
      assert.equal(aSends, 0); assert.equal(h.sends.length, 1);
      bResume.resolve(); await bWork;
      assert.equal((await h.receipt()).state, 'PROCESSED');
    });
  }
  test('MySQL receipt lease expiring during final read prevents external dispatch', async () => {
    const h = await fixture('COMPLETED'), receipt = await h.receipt();
    let reads = 0;
    const client = new Proxy(prisma, { get(target, prop) {
      if (prop !== 'paymentReceipt') return target[prop];
      return new Proxy(target[prop], { get(model, operation) {
        if (operation !== 'findUnique') return model[operation];
        return async args => { const value = await model.findUnique(args); if (++reads === 2) h.advance(121000); return value; };
      } });
    } });
    await makePaymentIntegrity({ ...h.options, prisma: client }).processReceipt(receipt.id);
    assert.equal(h.sends.length, 0);
  });
  test('MySQL already processed receipt is never sent again', async () => {
    const h = await fixture('COMPLETED'), receipt = await h.receipt();
    await h.service.processReceipt(receipt.id); await h.service.processReceipt(receipt.id);
    assert.equal(h.sends.length, 1);
  });
  test('MySQL successful PENDING polls consume no failure budget; GET failures do', async () => {
    const h = await fixture();
    for (let i = 0; i < 25; i++) { h.advance(); await h.service.processAttempt(h.attempt.id); }
    assert.equal((await h.row()).tries, 0); assert.equal((await h.row()).state, 'PENDING');
    h.options.square.payments.get = async () => { throw new Error('timeout'); };
    for (let i = 1; i <= 2; i++) { h.advance(120000); await h.service.processAttempt(h.attempt.id); assert.equal((await h.row()).tries, i); }
    assert.equal((await h.row()).state, 'UNKNOWN');
  });
  test('MySQL prolonged APPROVED reaches REVIEW and administrator can safely requeue', async () => {
    const h = await fixture('APPROVED'); h.advance(25 * 3600000);
    await h.service.processAttempt(h.attempt.id);
    assert.equal((await h.row()).state, 'REVIEW'); assert.equal((await h.row()).activeUserId, h.user.id);
    await h.service.recoverReview(h.attempt.id, h.admin.id, 'requeue');
    await h.service.processAttempt(h.attempt.id);
    assert.equal((await h.row()).state, 'PENDING'); assert.equal((await h.row()).tries, 0);
    const audit = await prisma.paymentAttemptRecovery.findFirst({ where: { attemptId: h.attempt.id } });
    assert.equal(audit.operatorId, h.admin.id); assert.equal(audit.action, 'REQUEUE');
  });
  for (const status of ['COMPLETED', 'FAILED', 'CANCELED']) {
    test(`MySQL authoritative admin REVIEW recovery ${status} releases customer`, async () => {
      const h = await fixture();
      await prisma.paymentAttempt.update({ where: { id: h.attempt.id }, data: { state: 'REVIEW' } });
      h.remote.status = status; h.remote.updatedAt = new Date(+new Date(h.remote.updatedAt) + 1).toISOString();
      const result = await h.service.recoverReview(h.attempt.id, h.admin.id, 'reconcile');
      assert.equal(result.state, status === 'COMPLETED' ? status : 'FAILED'); assert.equal((await h.row()).activeUserId, null);
      assert.equal(Boolean(await h.receipt()), status === 'COMPLETED');
      assert.equal(await prisma.paymentAttemptRecovery.count({ where: { attemptId: h.attempt.id } }), 1);
    });
  }
  test('MySQL unsafe no-ID REVIEW cannot be blindly released; verified matching Square ID can resolve it', async () => {
    const h = await fixture();
    // A distinct attempt simulates provider success before any local Payment was written.
    const user = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'synthetic' } });
    const attempt = await h.service.createAttempt(user.id, randomUUID(), '5');
    await prisma.paymentAttempt.update({ where: { id: attempt.id }, data: { state: 'REVIEW', submittedAt: new Date(0), createCalls: 1 } });
    await assert.rejects(h.service.recoverReview(attempt.id, h.admin.id, 'failed'), { status: 400 });
    await assert.rejects(h.service.recoverReview(attempt.id, h.admin.id, 'release-undispatched'), { status: 409 });
    await assert.rejects(h.service.recoverReview(attempt.id, h.admin.id, 'reconcile'), { status: 409 });
    await assert.rejects(h.service.recoverReview(attempt.id, h.admin.id, 'requeue'), { status: 409 });
    await assert.rejects(h.service.recoverReview(attempt.id, h.user.id, 'requeue'), { status: 403 });
    assert.equal((await prisma.paymentAttempt.findUnique({ where: { id: attempt.id } })).activeUserId, user.id);
    h.remote.id = `sq-${randomUUID()}`; h.remote.referenceId = attempt.id; h.remote.status = 'COMPLETED';
    await h.service.recoverReview(attempt.id, h.admin.id, 'reconcile', h.remote.id);
    assert.equal((await prisma.paymentAttempt.findUnique({ where: { id: attempt.id } })).activeUserId, null);
  });
  test('MySQL audited no-ID release requires durable proof of zero CreatePayment dispatches', async () => {
    const h = await fixture();
    const user = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'synthetic' } });
    const attempt = await h.service.createAttempt(user.id, randomUUID(), '5');
    await prisma.paymentAttempt.update({ where: { id: attempt.id }, data: { state: 'REVIEW', sourceEncrypted: seal({ sourceId: 'cnon:synthetic' }) } });
    const result = await h.service.recoverReview(attempt.id, h.admin.id, 'release-undispatched');
    assert.equal(result.state, 'FAILED');
    const row = await prisma.paymentAttempt.findUnique({ where: { id: attempt.id } });
    assert.equal(row.activeUserId, null); assert.equal(row.sourceEncrypted, null);
    assert.equal(await prisma.paymentAttemptRecovery.count({ where: { attemptId: attempt.id } }), 1);
  });
  test('MySQL REVIEW rejects mismatched provider reference without mutation', async () => {
    const h = await fixture(); await prisma.paymentAttempt.update({ where: { id: h.attempt.id }, data: { state: 'REVIEW' } });
    h.remote.referenceId = randomUUID();
    await assert.rejects(h.service.recoverReview(h.attempt.id, h.admin.id, 'reconcile'));
    assert.equal((await h.row()).state, 'REVIEW'); assert.equal((await h.row()).activeUserId, h.user.id);
  });
  test('MySQL receipt persists exact provider payload across template and configuration changes', async () => {
    const h = await fixture('COMPLETED'), receipt = await h.receipt();
    const original = unseal(receipt.payloadEncrypted).providerRequest;
    const sent = [];
    const versionB = makePaymentIntegrity({ ...h.options,
      receiptPayload: () => ({ from: 'changed@example.test', to: 'changed@example.test', subject: 'B', html: 'B' }),
      sendReceiptEmail: async request => { sent.push(request); return sent.length === 1 ? { error: {} } : { data: { id: 'mail' } }; } });
    await versionB.processReceipt(receipt.id); h.advance(); await versionB.processReceipt(receipt.id);
    assert.deepEqual(sent[0], sent[1]); assert.deepEqual(sent[1].providerRequest, original);
    assert.equal(original.subject, buildReceiptPayload({ amountCents: 500 }).subject);
  });
}
