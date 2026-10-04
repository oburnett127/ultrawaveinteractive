const { randomUUID } = require('node:crypto');
const { parseAmount, outcome, PaymentError, identifier, publicAttempt } = require('./paymentContract.cjs');
const secrets = require('./paymentSecrets.cjs');
const { buildReceiptPayload } = require('./paymentReceiptPayload.cjs');
const { logSquareWebhook } = require('./squareWebhookLog.cjs');
const FINAL = ['COMPLETED', 'FAILED'];
const LEASE_MS = 120_000;
const RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
const RECONCILE_WINDOW_MS = 24 * 60 * 60 * 1000;
const networkOptions = { timeoutInSeconds: 30, maxRetries: 0 };

function makePaymentIntegrity({ prisma, square, billing = null, sendReceiptEmail, seal = secrets.seal, unseal = secrets.unseal, now = () => new Date(), log = logSquareWebhook, receiptPayload = buildReceiptPayload }) {
  const deadline = (attempt) => attempt.reconciliationDeadline || new Date(+(attempt.submittedAt || attempt.createdAt) + RECONCILE_WINDOW_MS);
  async function owned(id, userId) {
    const attempt = await prisma.paymentAttempt.findFirst({ where: { id, userId } });
    if (!attempt) throw new PaymentError('Payment attempt not found.', 404);
    return attempt;
  }
  async function createAttempt(userId, clientRequestId, amount) {
    if (typeof clientRequestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(clientRequestId)) throw new PaymentError('A stable payment request ID is required.', 400);
    const cents = parseAmount(amount);
    return prisma.$transaction(async (tx) => {
      // Serialize intent creation for this user, including different browser tabs.
      await tx.$queryRaw`SELECT id FROM User WHERE id = ${userId} FOR UPDATE`;
      const prior = await tx.paymentAttempt.findUnique({ where: { userId_clientRequestId: { userId, clientRequestId } } });
      if (prior) {
        if (prior.amount !== cents) throw new PaymentError('This attempt has a different amount. Check its status.');
        return publicAttempt(prior);
      }
      const active = await tx.paymentAttempt.findUnique({ where: { activeUserId: userId } });
      if (active) return publicAttempt(active);
      return publicAttempt(await tx.paymentAttempt.create({ data: {
        id: randomUUID(), userId, clientRequestId, activeUserId: userId,
        idempotencyKey: randomUUID(), amount: cents, currency: 'USD',
      } }));
    });
  }
  async function latest(userId) {
    const active = await prisma.paymentAttempt.findUnique({ where: { activeUserId: userId } });
    return publicAttempt(active || await prisma.paymentAttempt.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } }));
  }
  async function submit(id, userId, sourceId) {
    await owned(id, userId);
    if (typeof sourceId !== 'string' || !sourceId.startsWith('cnon:') || sourceId.length > 512) {
      throw new PaymentError('A tokenized card source is required.', 400);
    }
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM PaymentAttempt WHERE id = ${id} FOR UPDATE`;
      const attempt = await tx.paymentAttempt.findUnique({ where: { id } });
      if (attempt.state !== 'READY') return; // Never replace a submitted source or amount.
      await tx.paymentAttempt.update({ where: { id }, data: {
        sourceEncrypted: seal({ sourceId }), submittedAt: now(), state: 'UNKNOWN', nextRunAt: now(),
        reconciliationDeadline: new Date(+now() + RECONCILE_WINDOW_MS),
      } });
    });
    await processAttempt(id);
    return publicAttempt(await owned(id, userId));
  }
  async function cancelReady(id, userId) {
    await owned(id, userId);
    const result = await prisma.paymentAttempt.updateMany({ where: { id, userId, state: 'READY', submittedAt: null },
      data: { state: 'FAILED', activeUserId: null, lastError: 'CANCELED_BEFORE_SUBMISSION' } });
    if (!result.count) throw new PaymentError('This payment was submitted. Check its status before making another.');
    return publicAttempt(await owned(id, userId));
  }
  async function claim(model, id, states) {
    const token = randomUUID();
    const time = now();
    const changed = await prisma[model].updateMany({ where: {
      id, state: { in: [...states, 'PROCESSING'] }, nextRunAt: { lte: time },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: time } }],
    }, data: { leaseToken: token, leaseUntil: new Date(+time + LEASE_MS), state: 'PROCESSING' } });
    if (!changed.count) return null;
    const job = await prisma[model].findUnique({ where: { id } });
    return job?.leaseToken === token ? job : null;
  }
  async function finish(model, job, data) {
    return prisma[model].updateMany({ where: { id: job.id, leaseToken: job.leaseToken },
      data: { ...data, leaseToken: null, leaseUntil: null } });
  }
  async function failure(model, job, code, retryAfterMs = 0) {
    const tries = job.tries + 1;
    const expires = model === 'paymentAttempt' ? deadline(job) : new Date(+(job.firstSendAt || job.createdAt) + RETRY_WINDOW_MS);
    const review = tries >= 20 || +now() >= +expires;
    const changed = await finish(model, job, { state: review ? 'REVIEW' : model === 'paymentAttempt' ? 'UNKNOWN' : 'RETRYABLE',
      tries, lastError: code, nextRunAt: new Date(+now() + Math.max(retryAfterMs, Math.min(3600, 15 * 2 ** Math.min(tries, 8)) * 1000)) });
    if (!changed.count) return;
    log(review ? 'error' : 'warn', review ? 'Payment work requires manual review' : 'Payment work scheduled for retry', {
      eventId: model === 'squareWebhookEvent' ? job.id : undefined,
      localPaymentId: job.id, paymentId: job.squarePaymentId,
    });
  }
  async function enqueueReceipt(tx, payment) {
    if (payment.status !== 'COMPLETED' || payment.receiptSent) return;
    const [existing] = await tx.$queryRaw`SELECT id FROM PaymentReceipt WHERE paymentId = ${payment.id} FOR UPDATE`;
    if (existing) return;
    const user = await tx.user.findUnique({ where: { id: payment.userId }, select: { email: true, name: true } });
    const payload = { providerRequest: receiptPayload({ to: user.email, customerName: user.name, amountCents: payment.amount,
      paymentId: payment.squarePaymentId, cardBrand: payment.cardBrand, cardLast4: payment.cardLast4 }) };
    await tx.paymentReceipt.create({ data: { id: randomUUID(), paymentId: payment.id, payloadEncrypted: seal(payload) } });
  }
  async function applyPayment(tx, remote, expectedAttemptId) {
    if (!remote || !identifier(remote.id) || typeof remote.status !== 'string' || remote.status.length > 64 ||
        !remote.updatedAt || !Number.isFinite(+new Date(remote.updatedAt))) throw new Error('Invalid Square payment');
    // Use the returned locking-read contents: ordinary reads could retain a
    // snapshot established on a different webhook row under REPEATABLE READ.
    let [attempt] = expectedAttemptId
      ? await tx.$queryRaw`SELECT * FROM PaymentAttempt WHERE id = ${expectedAttemptId} FOR UPDATE`
      : await tx.$queryRaw`SELECT * FROM PaymentAttempt WHERE squarePaymentId = ${remote.id} FOR UPDATE`;
    if (!attempt && identifier(remote.referenceId)) {
      [attempt] = await tx.$queryRaw`SELECT * FROM PaymentAttempt WHERE id = ${remote.referenceId} FOR UPDATE`;
    }
    if (attempt) {
      if (remote.referenceId !== attempt.id || (attempt.squarePaymentId && attempt.squarePaymentId !== remote.id)) throw new Error('Payment identity mismatch');
    }
    let [payment] = await tx.$queryRaw`SELECT * FROM Payment WHERE squarePaymentId = ${remote.id} FOR UPDATE`;
    if (!attempt && !payment) throw new Error('Unmatched payment');
    const amount = remote.amountMoney?.amount;
    const expected = attempt || payment;
    if ((typeof amount !== 'bigint' && !Number.isSafeInteger(amount)) || BigInt(amount) !== BigInt(expected.amount) ||
        remote.amountMoney?.currency !== expected.currency || (attempt && payment && payment.userId !== attempt.userId)) throw new Error('Payment amount or owner mismatch');
    const timestamp = new Date(remote.updatedAt);
    const data = { status: remote.status, squareUpdatedAt: timestamp,
      orderId: typeof remote.orderId === 'string' ? remote.orderId : null,
      squareCustomerId: typeof remote.customerId === 'string' ? remote.customerId : null,
      cardBrand: typeof remote.cardDetails?.card?.cardBrand === 'string' ? remote.cardDetails.card.cardBrand : null,
      cardLast4: typeof remote.cardDetails?.card?.last4 === 'string' ? remote.cardDetails.card.last4 : null };
    if (payment) {
      const previous = payment.squareUpdatedAt;
      // Never regress a terminal state, even for an anomalous later timestamp.
      const finalConflict = FINAL.includes(outcome(payment.status)) && payment.status !== remote.status;
      if (finalConflict && (!previous || +timestamp >= +previous)) throw new Error('Conflicting final payment state');
      if (!previous || +timestamp > +previous) {
        const changed = await tx.payment.updateMany({ where: { id: payment.id, squareUpdatedAt: previous, status: payment.status }, data });
        if (changed.count !== 1) throw new Error('Concurrent Square version change');
        payment = { ...payment, ...data };
      } else if (+timestamp === +previous && payment.status !== remote.status) {
        throw new Error('Ambiguous Square version');
      }
    } else {
      payment = await tx.payment.create({ data: { ...data, userId: attempt.userId, amount: attempt.amount,
        currency: attempt.currency, squarePaymentId: remote.id, idempotencyKey: attempt.idempotencyKey } });
    }
    if (attempt) {
      const result = outcome(payment.status);
      const expired = !FINAL.includes(result) && +now() >= +deadline(attempt);
      const state = expired ? 'REVIEW' : result;
      await tx.paymentAttempt.update({ where: { id: attempt.id }, data: {
        squarePaymentId: payment.squarePaymentId, state, sourceEncrypted: null,
        activeUserId: FINAL.includes(state) ? null : attempt.userId,
        nextRunAt: new Date(+now() + 30_000), lastError: expired ? 'RECONCILIATION_DEADLINE' : null, leaseToken: null, leaseUntil: null,
      } });
    }
    await enqueueReceipt(tx, payment);
  }
  async function processAttempt(id) {
    const job = await claim('paymentAttempt', id, ['UNKNOWN', 'PENDING']);
    if (!job) return;
    try {
      let response;
      if (job.squarePaymentId) {
        response = await square.payments.get({ paymentId: job.squarePaymentId }, networkOptions);
      } else {
        // Bound charge replays; beyond this window require operator reconciliation.
        if (!job.sourceEncrypted || !job.submittedAt || +now() - +job.submittedAt >= RETRY_WINDOW_MS) {
          await finish('paymentAttempt', job, { state: 'REVIEW', lastError: 'CREATE_REPLAY_WINDOW_EXPIRED' });
          log('error', 'Payment attempt requires manual reconciliation', { localPaymentId: id });
          return;
        }
        const source = unseal(job.sourceEncrypted);
        // Dispatch count is separate from failed processing attempts. Persist it
        // before the API call so a crash can never turn a replay into a first call.
        const time = now();
        const dispatched = await prisma.paymentAttempt.updateMany({ where: { id, leaseToken: job.leaseToken,
          createCalls: job.createCalls, state: 'PROCESSING', activeUserId: job.userId,
          squarePaymentId: null, leaseUntil: { gt: time },
          submittedAt: { gt: new Date(+time - RETRY_WINDOW_MS) },
        }, data: { createCalls: { increment: 1 }, leaseUntil: new Date(+time + LEASE_MS) } });
        if (!dispatched.count) return;
        // A delayed counter acknowledgment is not permission to dispatch. Read
        // durable ownership again and perform no awaited work after this check.
        const current = await prisma.paymentAttempt.findUnique({ where: { id } });
        const dispatchTime = now();
        if (!current || current.state !== 'PROCESSING' || current.leaseToken !== job.leaseToken ||
            !current.leaseUntil || +current.leaseUntil <= +dispatchTime || current.squarePaymentId ||
            current.activeUserId !== job.userId || current.userId !== job.userId ||
            !current.submittedAt || +current.submittedAt !== +job.submittedAt ||
            +dispatchTime - +current.submittedAt >= RETRY_WINDOW_MS ||
            current.createCalls !== job.createCalls + 1 || current.idempotencyKey !== job.idempotencyKey ||
            current.sourceEncrypted !== job.sourceEncrypted || current.amount !== job.amount ||
            current.currency !== job.currency) return;
        job.firstCreate = job.createCalls === 0;
        response = await square.payments.create({ ...source,
          idempotencyKey: job.idempotencyKey, referenceId: job.id,
          amountMoney: { amount: BigInt(job.amount), currency: 'USD' }, autocomplete: true,
        }, networkOptions);
      }
      // API errors without a Payment are uncertain, never proof that no charge exists.
      if (!response.payment) throw new Error('Square outcome unknown');
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM PaymentAttempt WHERE id = ${id} FOR UPDATE`;
        const current = await tx.paymentAttempt.findUnique({ where: { id } });
        if (current.leaseToken !== job.leaseToken) return;
        await applyPayment(tx, response.payment, id);
        await tx.paymentAttempt.update({ where: { id }, data: { leaseToken: null, leaseUntil: null } });
      });
    } catch (error) {
      // Only an explicit first-call card decline proves failure. A later error
      // after an uncertain call never releases the active payment identity.
      const declines = new Set(['CARD_DECLINED', 'GENERIC_DECLINE', 'INSUFFICIENT_FUNDS', 'CVV_FAILURE', 'ADDRESS_VERIFICATION_FAILURE', 'CARD_EXPIRED']);
      if (!job.squarePaymentId && job.firstCreate && error.statusCode === 400 &&
          Array.isArray(error.errors) && error.errors.length && error.errors.every((item) => declines.has(item.code))) {
        await finish('paymentAttempt', job, { state: 'FAILED', activeUserId: null, sourceEncrypted: null, lastError: 'CARD_DECLINED' });
        return;
      }
      await failure('paymentAttempt', job, error instanceof secrets.PaymentDataError ? error.code : 'SQUARE_OR_PERSISTENCE_UNCERTAIN');
    }
  }
  async function status(id, userId) {
    // GET polling is read-only. Submit and the existing worker own reconciliation.
    return publicAttempt(await owned(id, userId));
  }
  async function acceptEvent(event) {
    if (!event || !identifier(event.event_id) || typeof event.type !== 'string' || event.type.length > 64) throw new PaymentError('Invalid webhook event.', 400);
    if (require('./serviceBillingData.cjs').INVOICE_EVENTS.has(event.type)) {
      if (!billing) throw new PaymentError('Invoice tracking is not configured.', 503);
      return billing.acceptEvent(event);
    }
    if (!event.type.startsWith('payment.')) return { ignored: true };
    const paymentId = event.data?.object?.payment?.id;
    if (!identifier(paymentId)) throw new PaymentError('Missing payment identity.', 400);
    try {
      await prisma.squareWebhookEvent.create({ data: { id: event.event_id, eventType: event.type, squarePaymentId: paymentId } });
    } catch (error) {
      if (error.code !== 'P2002') throw error;
      const prior = await prisma.squareWebhookEvent.findUnique({ where: { id: event.event_id } });
      if (!prior || prior.squarePaymentId !== paymentId || prior.eventType !== event.type) throw new PaymentError('Conflicting event identity.', 400);
    }
    log('info', 'Webhook durably accepted', { eventId: event.event_id, eventType: event.type, paymentId });
    return { accepted: true };
  }
  async function processEvent(id) {
    const job = await claim('squareWebhookEvent', id, ['RECEIVED', 'RETRYABLE']);
    if (!job) return;
    try {
      if (job.squareInvoiceId) {
        if (!billing) throw new Error('Invoice tracking is not configured');
        await billing.processEvent(job);
        await finish('squareWebhookEvent', job, { state: 'PROCESSED', lastError: null });
        return;
      }
      // Fetch current authoritative state; webhook arrival time is not a version.
      const response = await square.payments.get({ paymentId: job.squarePaymentId }, networkOptions);
      if (response.payment?.id !== job.squarePaymentId) throw new Error('Square identity mismatch');
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM SquareWebhookEvent WHERE id = ${id} FOR UPDATE`;
        const current = await tx.squareWebhookEvent.findUnique({ where: { id } });
        if (current.leaseToken !== job.leaseToken) return;
        await applyPayment(tx, response.payment);
        await tx.squareWebhookEvent.update({ where: { id }, data: { state: 'PROCESSED', leaseToken: null, leaseUntil: null, lastError: null } });
      });
    } catch (error) {
      await failure('squareWebhookEvent', job, error instanceof secrets.PaymentDataError ? error.code : 'PAYMENT_RECONCILIATION_FAILED', job.squareInvoiceId && Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : 0);
    }
  }
  async function processReceipt(id) {
    const job = await claim('paymentReceipt', id, ['RECEIVED', 'RETRYABLE']);
    if (!job) return;
    try {
      if (job.firstSendAt && +now() - +job.firstSendAt >= RETRY_WINDOW_MS) {
        await finish('paymentReceipt', job, { state: 'REVIEW', lastError: 'PROVIDER_DEDUP_WINDOW_EXPIRED' });
        log('error', 'Receipt requires manual provider verification', { localPaymentId: job.paymentId });
        return;
      }
      const payload = unseal(job.payloadEncrypted);
      // Pre-correction outboxes lack the immutable provider request. Never guess
      // an already-used payload from the current template.
      if (!payload?.providerRequest || typeof payload.providerRequest.from !== 'string' ||
          typeof payload.providerRequest.subject !== 'string' || typeof payload.providerRequest.html !== 'string' ||
          typeof payload.providerRequest.to !== 'string') {
        await finish('paymentReceipt', job, { state: 'REVIEW', lastError: 'RECEIPT_PAYLOAD_FORMAT' });
        return;
      }
      const time = now();
      // Renew only a still-valid claim, committing first-send time before Resend.
      const started = await prisma.paymentReceipt.updateMany({ where: { id, leaseToken: job.leaseToken,
        state: 'PROCESSING', leaseUntil: { gt: time },
        OR: [{ firstSendAt: null }, { firstSendAt: { gt: new Date(+time - RETRY_WINDOW_MS) } }],
      }, data: { firstSendAt: job.firstSendAt || time, leaseUntil: new Date(+time + LEASE_MS) } });
      if (!started.count) return;
      // Re-read after the awaited write. A paused write response is not permission
      // to send. No awaited work belongs between this final check and dispatch.
      const current = await prisma.paymentReceipt.findUnique({ where: { id } });
      const sendTime = now();
      if (!current || current.state !== 'PROCESSING' || current.leaseToken !== job.leaseToken ||
          +current.leaseUntil <= +sendTime || !current.firstSendAt ||
          +sendTime - +current.firstSendAt >= RETRY_WINDOW_MS) return;
      const response = await sendReceiptEmail({ providerRequest: payload.providerRequest,
        paymentId: job.paymentId, idempotencyKey: `payment-receipt/${job.id}` });
      if (response?.error || !response?.data?.id) throw new Error('Receipt provider did not confirm acceptance');
      await prisma.$transaction(async (tx) => {
        const sent = await tx.paymentReceipt.updateMany({ where: { id, leaseToken: job.leaseToken },
          data: { state: 'PROCESSED', providerId: response.data.id, leaseToken: null, leaseUntil: null, lastError: null } });
        if (sent.count) await tx.payment.update({ where: { id: job.paymentId }, data: { receiptSent: true } });
      });
    } catch (error) {
      await failure('paymentReceipt', job, error instanceof secrets.PaymentDataError ? error.code : 'RECEIPT_UNCONFIRMED');
    }
  }
  async function requireOperator(userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { isAdmin: true, isActive: true } });
    if (!user?.isAdmin || !user.isActive) throw new PaymentError('Administrator authorization required.', 403);
  }
  async function reviews(operatorId) {
    await requireOperator(operatorId);
    return prisma.paymentAttempt.findMany({ where: { state: 'REVIEW' }, orderBy: { updatedAt: 'asc' }, take: 100,
      select: { id: true, userId: true, amount: true, currency: true, squarePaymentId: true, submittedAt: true,
        reconciliationDeadline: true, tries: true, lastError: true } });
  }
  async function recoverReview(id, operatorId, action, squarePaymentId) {
    await requireOperator(operatorId);
    if (!['reconcile', 'requeue', 'release-undispatched'].includes(action)) throw new PaymentError('Unsupported payment recovery action.', 400);
    const attempt = await prisma.paymentAttempt.findUnique({ where: { id } });
    if (!attempt || attempt.state !== 'REVIEW') throw new PaymentError('Attempt must be in REVIEW.');
    const paymentId = attempt.squarePaymentId || squarePaymentId;
    if (squarePaymentId && attempt.squarePaymentId && squarePaymentId !== attempt.squarePaymentId) throw new PaymentError('Payment identity mismatch.');
    let remote;
    if (action === 'reconcile') {
      if (!identifier(paymentId)) throw new PaymentError('A verified Square payment ID is required. Unknown payments cannot be released.');
      const response = await square.payments.get({ paymentId }, networkOptions);
      if (response.payment?.id !== paymentId) throw new PaymentError('Square did not confirm the payment identity.');
      remote = response.payment;
    }
    const result = await prisma.$transaction(async (tx) => {
      const [current] = await tx.$queryRaw`SELECT * FROM PaymentAttempt WHERE id = ${id} FOR UPDATE`;
      if (current.state !== 'REVIEW' || (current.leaseUntil && +current.leaseUntil > +now())) throw new PaymentError('Attempt changed; inspect its current status.');
      if (action === 'release-undispatched') {
        // Every CreatePayment dispatch first increments createCalls under its
        // token. Zero proves no worker was permitted to issue the external call.
        // Clearing the token in this locked transaction fences any waiting worker.
        if (current.squarePaymentId || current.createCalls !== 0) throw new PaymentError('A payment may have been dispatched. Authoritative Square reconciliation is required.');
        await tx.paymentAttempt.update({ where: { id }, data: { state: 'FAILED', activeUserId: null, sourceEncrypted: null,
          leaseToken: null, leaseUntil: null, lastError: 'OPERATOR_RELEASE_UNDISPATCHED' } });
      } else if (action === 'requeue') {
        if (!current.squarePaymentId && (!current.sourceEncrypted || !current.submittedAt || +now() - +current.submittedAt >= RETRY_WINDOW_MS)) {
          throw new PaymentError('No-ID replay window expired. Locate the original payment with Square; do not release or retry with a new key.');
        }
        await tx.paymentAttempt.update({ where: { id }, data: { state: 'UNKNOWN', tries: 0, nextRunAt: now(),
          reconciliationDeadline: new Date(+now() + RECONCILE_WINDOW_MS), lastError: null, leaseToken: null, leaseUntil: null } });
      } else {
        await applyPayment(tx, remote, id);
      }
      await tx.paymentAttemptRecovery.create({ data: { id: randomUUID(), attemptId: id, operatorId,
        action: action.toUpperCase(), squarePaymentId: remote?.id || current.squarePaymentId || null } });
      return publicAttempt(await tx.paymentAttempt.findUnique({ where: { id } }));
    });
    log('info', 'Administrator reconciled payment review', { localPaymentId: id, paymentId: remote?.id });
    return result;
  }
  async function tick(shouldStop = () => global.__SHUTTING_DOWN__) {
    for (const [model, states, process] of [
      ['paymentAttempt', ['UNKNOWN', 'PENDING', 'PROCESSING'], processAttempt],
      ['squareWebhookEvent', ['RECEIVED', 'RETRYABLE', 'PROCESSING'], processEvent],
      ['paymentReceipt', ['RECEIVED', 'RETRYABLE', 'PROCESSING'], processReceipt],
    ]) {
      if (shouldStop()) return;
      const jobs = await prisma[model].findMany({ where: { ...(billing && model === 'squareWebhookEvent' ? { squareInvoiceId: null } : {}), state: { in: states }, nextRunAt: { lte: now() },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now() } }] }, orderBy: { nextRunAt: 'asc' }, take: 10 });
      for (const job of jobs) {
        if (shouldStop()) return;
        await process(job.id);
      }
    }
  }
  async function tickBilling(shouldStop = () => global.__SHUTTING_DOWN__) {
    if (!billing || shouldStop()) return;
    const jobs = await prisma.squareWebhookEvent.findMany({ where: { billingScope: billing.scope,
      state: { in: ['RECEIVED', 'RETRYABLE', 'PROCESSING'] }, nextRunAt: { lte: now() },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now() } }] }, orderBy: [{ nextRunAt: 'asc' }, { id: 'asc' }], take: 10 });
    for (const job of jobs) { if (shouldStop()) return; await processEvent(job.id); }
    if (!shouldStop()) await billing.tick(shouldStop);
  }
  return { createAttempt, latest, owned, submit, cancelReady, status, acceptEvent, processEvent, processAttempt, processReceipt, tick, tickBilling, reviews, recoverReview };
}
module.exports = { makePaymentIntegrity };
