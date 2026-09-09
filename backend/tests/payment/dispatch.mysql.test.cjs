const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { makePaymentIntegrity } = require('../../lib/paymentIntegrity.cjs');
const { seal, unseal } = require('../../lib/paymentSecrets.cjs');

const url = process.env.PAYMENT_TEST_DATABASE_URL;
if (!url) {
  test('dispatch regressions require disposable MySQL', { skip: true }, () => {});
} else {
  assert.equal(new URL(url).pathname, '/payment_integrity_test');
  const prisma = new PrismaClient({ datasources: { db: { url } }, log: [] });
  process.env.PAYMENT_DATA_KEY = 'ab'.repeat(32);
  test.after(() => prisma.$disconnect());
  const regression = (name, fn) => test(`MySQL dispatch: ${name}`, { timeout: 15000 }, fn);
  function gate(t) {
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    t.after(() => resolve());
    return { promise, resolve };
  }
  function wrapModel(client, name, overrides) {
    return new Proxy(client, { get(target, property) {
      if (property !== name) return target[property];
      return new Proxy(target[property], { get(model, operation) {
        return overrides[operation] || model[operation];
      } });
    } });
  }
  async function fixture() {
    const user = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'synthetic' } });
    const admin = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'synthetic', isAdmin: true } });
    let time = new Date(Date.now() + 1000);
    const calls = [];
    const remote = { id: `sq-${randomUUID()}`, status: 'PENDING', updatedAt: time.toISOString(), amountMoney: { amount: 500n, currency: 'USD' } };
    const square = { payments: {
      async create(request) { calls.push(request); return { payment: remote }; },
      async get() { return { payment: remote }; },
    } };
    const options = { prisma, square, seal, unseal, now: () => time, log() {}, sendReceiptEmail: async () => { throw new Error('Unexpected receipt send'); } };
    const service = makePaymentIntegrity(options);
    const attempt = await service.createAttempt(user.id, randomUUID(), '5.00');
    remote.referenceId = attempt.id;
    // Seed the durable post-submission boundary; all dispatch/recovery operations
    // below use the real production service and real Prisma/MySQL writes.
    const original = await prisma.paymentAttempt.update({ where: { id: attempt.id }, data: {
      state: 'UNKNOWN', submittedAt: time, sourceEncrypted: seal({ sourceId: 'cnon:synthetic-original' }),
      reconciliationDeadline: new Date(+time + 24 * 3600000), nextRunAt: time,
    } });
    return { user, admin, attempt, original, calls, options, service, remote,
      advance(ms) { time = new Date(+time + ms); },
      row() { return prisma.paymentAttempt.findUnique({ where: { id: attempt.id } }); },
      update(data) { return prisma.paymentAttempt.update({ where: { id: attempt.id }, data }); },
      async expireToReview() { this.advance(25 * 3600000); await service.processAttempt(attempt.id); assert.equal((await this.row()).state, 'REVIEW'); },
      release() { return service.recoverReview(attempt.id, admin.id, 'release-undispatched'); },
    };
  }
  function pauseCounter(t, h, before = false) {
    const paused = gate(t), resume = gate(t), issued = gate(t);
    let counterResult;
    const client = wrapModel(prisma, 'paymentAttempt', { async updateMany(args) {
      if (!args.data.createCalls) return prisma.paymentAttempt.updateMany(args);
      if (before) { paused.resolve(); await resume.promise; }
      const write = prisma.paymentAttempt.updateMany(args).then(result => result);
      issued.resolve();
      const result = await write;
      counterResult = result;
      if (!before) { paused.resolve(); await resume.promise; }
      return result;
    } });
    const service = makePaymentIntegrity({ ...h.options, prisma: client });
    return { paused, resume, issued, result: () => counterResult, work: service.processAttempt(h.attempt.id) };
  }
  for (const scenario of ['window expired', 'claim replaced', 'REVIEW', 'Square ID attached', 'lease expired', 'active ownership lost', 'valid claim']) {
    regression(`final validation after committed counter: ${scenario}`, async t => {
      const h = await fixture(), a = pauseCounter(t, h);
      await a.paused.promise;
      assert.equal((await h.row()).createCalls, 1);
      if (scenario === 'window expired') {
        h.advance(25 * 3600000);
        // Keep the lease valid to isolate the original replay-window predicate.
        await h.update({ leaseUntil: new Date(+h.original.submittedAt + 25 * 3600000 + 120000) });
      }
      if (scenario === 'claim replaced') {
        h.advance(121000);
        // A second production worker claims the expired lease, then pauses before
        // its own evidence write so only A's external-call count is under test.
        const b = pauseCounter(t, h, true);
        await b.paused.promise;
        a.resume.resolve(); await a.work;
        assert.equal(h.calls.length, 0);
        await h.update({ state: 'REVIEW', leaseToken: null, leaseUntil: null });
        b.resume.resolve(); await b.work;
      } else {
        if (scenario === 'REVIEW') await h.update({ state: 'REVIEW' });
        if (scenario === 'Square ID attached') await h.update({ squarePaymentId: h.remote.id });
        if (scenario === 'lease expired') h.advance(120000);
        if (scenario === 'active ownership lost') await h.update({ activeUserId: null });
        a.resume.resolve(); await a.work;
      }
      assert.equal(h.calls.length, scenario === 'valid claim' ? 1 : 0);
      const row = await h.row();
      assert.equal(row.createCalls, 1);
      if (scenario !== 'active ownership lost') assert.equal(row.activeUserId, h.user.id);
      if (scenario === 'valid claim') assert.deepEqual(h.calls[0], {
        sourceId: 'cnon:synthetic-original', idempotencyKey: h.original.idempotencyKey,
        referenceId: h.attempt.id, amountMoney: { amount: 500n, currency: 'USD' }, autocomplete: true,
      });
    });
  }
  regression('lease expires while final read acknowledgment is delayed', async () => {
    const h = await fixture();
    let reads = 0;
    const client = wrapModel(prisma, 'paymentAttempt', { async findUnique(args) {
      const row = await prisma.paymentAttempt.findUnique(args);
      if (++reads === 2) h.advance(120000);
      return row;
    } });
    await makePaymentIntegrity({ ...h.options, prisma: client }).processAttempt(h.attempt.id);
    assert.equal(h.calls.length, 0); assert.equal((await h.row()).createCalls, 1);
  });
  regression('release wins while stale counter write waits on the operator row lock', async t => {
    const h = await fixture(), a = pauseCounter(t, h, true);
    await a.paused.promise;
    await h.expireToReview(); // Another production worker escalates expired no-ID work.
    const locked = gate(t), commit = gate(t);
    const operatorClient = new Proxy(prisma, { get(target, property) {
      if (property !== '$transaction') return target[property];
      return fn => target.$transaction(async tx => fn(wrapModel(tx, 'paymentAttemptRecovery', {
        async create(args) { locked.resolve(); await commit.promise; return tx.paymentAttemptRecovery.create(args); },
      })), { timeout: 10000 });
    } });
    const operator = makePaymentIntegrity({ ...h.options, prisma: operatorClient });
    const release = operator.recoverReview(h.attempt.id, h.admin.id, 'release-undispatched');
    await locked.promise; // Release mutation owns the row lock, before audit/commit.
    // The paused worker now issues its conditional update while release holds the
    // lock. Awaiting completion after commit proves the stale predicate lost.
    a.resume.resolve(); await a.issued.promise;
    commit.resolve(); await release; await a.work;
    assert.equal(a.result().count, 0);
    const row = await h.row();
    assert.equal(row.state, 'FAILED'); assert.equal(row.activeUserId, null);
    assert.equal(row.createCalls, 0); assert.equal(h.calls.length, 0);
    assert.equal(await prisma.paymentAttemptRecovery.count({ where: { attemptId: row.id } }), 1);
  });
  regression('dispatch evidence wins before operator release', async t => {
    const h = await fixture(), a = pauseCounter(t, h);
    await a.paused.promise;
    assert.equal((await h.row()).createCalls, 1);
    await h.expireToReview();
    await assert.rejects(h.release(), { status: 409 });
    assert.equal((await h.row()).activeUserId, h.user.id);
    assert.equal((await h.service.createAttempt(h.user.id, randomUUID(), '5')).id, h.attempt.id);
    a.resume.resolve(); await a.work;
    assert.equal(h.calls.length, 0);
    assert.equal(await prisma.paymentAttemptRecovery.count({ where: { attemptId: h.attempt.id } }), 0);
  });
  for (const boundary of ['before counter persistence', 'process stops after counter commit', 'Square throws', 'post-Square persistence fails', 'counter acknowledgment fails']) {
    regression(`crash boundary: ${boundary}`, async () => {
      const h = await fixture();
      let client = wrapModel(prisma, 'paymentAttempt', { async updateMany(args) {
        if (args.data.createCalls) {
          if (boundary === 'before counter persistence') throw new Error('Synthetic counter failure');
          const result = await prisma.paymentAttempt.updateMany(args);
          if (['process stops after counter commit', 'counter acknowledgment fails'].includes(boundary)) throw new Error('Synthetic lost acknowledgment');
          return result;
        }
        // Simulate process death: neither dispatch nor catch-path state writes run.
        if (boundary === 'process stops after counter commit' && args.data.tries) throw new Error('Synthetic process stopped');
        return prisma.paymentAttempt.updateMany(args);
      } });
      if (boundary === 'Square throws') h.options.square.payments.create = async request => { h.calls.push(request); throw new Error('Synthetic uncertain Square outcome'); };
      if (boundary === 'post-Square persistence fails') client = new Proxy(client, { get(target, property) {
        if (property !== '$transaction') return target[property];
        return () => prisma.$transaction(async tx => {
          // Actual database rejection after provider success, not an in-memory DB.
          await tx.$executeRaw`INSERT INTO PaymentAttemptRecovery (id, attemptId, operatorId, action) VALUES (${randomUUID()}, ${randomUUID()}, ${h.admin.id}, 'RECONCILE')`;
        });
      } });
      const work = makePaymentIntegrity({ ...h.options, prisma: client }).processAttempt(h.attempt.id);
      if (boundary === 'process stops after counter commit') await assert.rejects(work, /process stopped/);
      else await work;
      const row = await h.row();
      const expectedCalls = ['Square throws', 'post-Square persistence fails'].includes(boundary) ? 1 : 0;
      assert.equal(h.calls.length, expectedCalls);
      assert.equal(row.createCalls, boundary === 'before counter persistence' ? 0 : 1);
      assert.equal(row.activeUserId, h.user.id);
      assert.equal(row.state, boundary === 'process stops after counter commit' ? 'PROCESSING' : 'UNKNOWN');
      if (boundary === 'post-Square persistence fails') {
        assert.equal(await prisma.payment.count({ where: { squarePaymentId: h.remote.id } }), 0);
        assert.equal(row.sourceEncrypted, h.original.sourceEncrypted);
        h.advance(31000); await h.service.processAttempt(h.attempt.id);
        assert.equal((await h.row()).state, 'PENDING');
        assert.deepEqual(h.calls[0], h.calls[1]);
      } else {
        await h.expireToReview();
        if (row.createCalls) await assert.rejects(h.release(), { status: 409 });
        else assert.equal((await h.release()).state, 'FAILED');
      }
    });
  }
  for (const action of ['release-undispatched', 'requeue', 'reconcile']) {
    regression(`audit insert failure rolls back ${action}`, async () => {
      const h = await fixture();
      await h.update({ state: 'REVIEW' });
      const before = await h.row();
      const client = new Proxy(prisma, { get(target, property) {
        if (property !== '$transaction') return target[property];
        return fn => target.$transaction(tx => fn(wrapModel(tx, 'paymentAttemptRecovery', {
          // Force a real FK violation in the mandatory audit insertion.
          create: args => tx.paymentAttemptRecovery.create({ ...args, data: { ...args.data, attemptId: randomUUID() } }),
        })));
      } });
      const service = makePaymentIntegrity({ ...h.options, prisma: client });
      await assert.rejects(service.recoverReview(h.attempt.id, h.admin.id, action, action === 'reconcile' ? h.remote.id : undefined), { code: 'P2003' });
      assert.deepEqual(await h.row(), before);
      assert.equal(await prisma.paymentAttemptRecovery.count({ where: { attemptId: h.attempt.id } }), 0);
      assert.equal(await prisma.payment.count({ where: { squarePaymentId: h.remote.id } }), 0);
      assert.equal(h.calls.length, 0);
    });
  }
}
