const { randomUUID } = require('node:crypto');
const { PaymentError } = require('./paymentContract.cjs');
const { identifier, chooseAgreement, projectInvoice, projectPayment, invoiceReport, localDate, calendarDate } = require('./serviceBillingData.cjs');
const LEASE_MS = 120000;
const retryDelay = tries => Math.min(3600000, 15000 * 2 ** Math.min(tries, 8));
function makeServiceBilling({ prisma, reader, config, now = () => new Date() }) {
  const scope = config.scope;
  const invoiceKey = squareInvoiceId => ({ scope_squareInvoiceId: { scope, squareInvoiceId } });
  async function acceptEvent(event) {
    const invoiceId = event.data?.object?.invoice?.id || event.data?.id;
    if (event.merchant_id !== config.merchantId || !identifier(invoiceId) ||
        (event.data?.id && event.data.id !== invoiceId) || !event.created_at || Number.isNaN(Date.parse(event.created_at))) throw new PaymentError('Invalid invoice event identity.', 400);
    const data = { id: event.event_id, eventType: event.type, squarePaymentId: '', squareInvoiceId: invoiceId, billingScope: scope, occurredAt: new Date(event.created_at) };
    try { await prisma.squareWebhookEvent.create({ data }); }
    catch (error) {
      if (error.code !== 'P2002') throw error;
      const prior = await prisma.squareWebhookEvent.findUnique({ where: { id: event.event_id } });
      if (prior?.squareInvoiceId !== invoiceId || prior?.billingScope !== scope || prior?.eventType !== event.type) throw new PaymentError('Conflicting event identity.', 400);
    }
    return { accepted: true };
  }
  async function syncInvoice(squareInvoiceId, event) {
    if (!identifier(squareInvoiceId)) throw Error('Invalid invoice identity');
    const row = await prisma.serviceInvoice.upsert({ where: invoiceKey(squareInvoiceId), create: { scope, squareInvoiceId }, update: {} });
    const leaseToken = randomUUID(), time = now();
    const claimed = await prisma.serviceInvoice.updateMany({ where: { id: row.id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: time } }] },
      data: { leaseToken, leaseUntil: new Date(+time + LEASE_MS) } });
    if (!claimed.count) throw Error('Invoice sync busy');
    try {
      let invoice;
      try { invoice = await reader.invoice(squareInvoiceId); }
      catch (error) {
        if (error.statusCode !== 404 || event?.eventType !== 'invoice.deleted') throw error;
        // Signed deletion plus authoritative absence: retain history, suppress collection,
        // and require review. Never infer that the series or agreement has ended.
        const deleted = await prisma.serviceInvoice.updateMany({ where: { id: row.id, leaseToken, leaseUntil: { gt: now() } }, data: {
          squareInvoiceStatus: 'DELETED', outstandingAmountCents: 0n, reviewReason: 'DELETED_INVOICE',
          lastSyncedAt: now(), lastSyncError: null, leaseToken: null, leaseUntil: null } });
        if (!deleted.count) throw Error('Invoice deletion lease lost');
        return;
      }
      if (invoice.id !== squareInvoiceId || !config.locations.includes(invoice.locationId) || !Number.isInteger(invoice.version) || invoice.version < 0) throw Error('Invoice scope/version mismatch');
      const order = invoice.orderId ? await reader.order(invoice.orderId) : null;
      if (order && (order.id !== invoice.orderId || order.locationId !== invoice.locationId)) throw Error('Order identity mismatch');
      const paymentIds = [...new Set((order?.tenders || []).map(t => t.paymentId || t.id))];
      if (paymentIds.length > 100 || paymentIds.some(id => !identifier(id))) throw Error('Invalid or oversized tender set');
      const payments = [];
      // Sequential reads bound request pressure. Renew ownership between reads.
      for (const paymentId of paymentIds) {
        const renewed = await prisma.serviceInvoice.updateMany({ where: { id: row.id, leaseToken, leaseUntil: { gt: now() } }, data: { leaseUntil: new Date(+now() + LEASE_MS) } });
        if (!renewed.count) throw Error('Invoice lease expired');
        const p = await reader.payment(paymentId);
        if (p.id !== paymentId) throw Error('Payment identity mismatch');
        payments.push(projectPayment(p, invoice));
      }
      // Detect invoice changes during order/payment retrieval; replay instead of
      // storing a cross-version snapshot. Payment versions are independently guarded.
      const confirm = await reader.invoice(squareInvoiceId);
      if (confirm.id !== invoice.id || confirm.version !== invoice.version) throw Error('Invoice changed during sync');
      const projection = projectInvoice(invoice, order, payments);
      await prisma.$transaction(async tx => {
        // This conditional write obtains a row lock BEFORE reading associated rows.
        const fence = await tx.serviceInvoice.updateMany({ where: { id: row.id, leaseToken, leaseUntil: { gt: now() } }, data: { lastSyncError: null } });
        if (!fence.count) throw Error('Invoice lease lost');
        const current = await tx.serviceInvoice.findUnique({ where: { id: row.id } });
        if (current.squareInvoiceVersion != null && current.squareInvoiceVersion > invoice.version) throw Error('Invoice version regressed');
        const agreements = await tx.serviceBillingAgreement.findMany({ where: { customerMapping: { scope, squareCustomerId: invoice.primaryRecipient?.customerId || '' }, squareLocationId: invoice.locationId }, include: { customerMapping: true } });
        let agreement = current.associationMethod === 'MANUAL' ? agreements.find(a => a.id === current.billingAgreementId) : chooseAgreement(invoice, agreements);
        const associationIssue = current.associationMethod === 'MANUAL' && !agreement ? 'ASSOCIATION_CHANGED' : !agreement ? 'UNMATCHED_OR_AMBIGUOUS' : null;
        if (agreement && agreement.currency !== projection.data.currency) projection.data.reviewReason = [projection.data.reviewReason, 'AGREEMENT_CURRENCY'].filter(Boolean).join(',');
        const oldPayments = await tx.serviceInvoicePayment.findMany({ where: { serviceInvoiceId: row.id } });
        if (oldPayments.some(p => !payments.some(q => q.squarePaymentId === p.squarePaymentId))) throw Error('Payment history missing from order');
        for (const payment of payments) {
          const existing = await tx.serviceInvoicePayment.findUnique({ where: { scope_squarePaymentId: { scope, squarePaymentId: payment.squarePaymentId } } });
          if (existing && (existing.serviceInvoiceId !== row.id || +existing.squareUpdatedAt > +payment.squareUpdatedAt ||
              existing.amountCents !== payment.amountCents || existing.currency !== payment.currency || existing.refundedAmountCents > payment.refundedAmountCents ||
              (+existing.squareUpdatedAt === +payment.squareUpdatedAt && (existing.paymentStatus !== payment.paymentStatus || existing.refundedAmountCents !== payment.refundedAmountCents)))) throw Error('Payment identity/version mismatch');
          if (existing?.paidAt && payment.paymentStatus === 'COMPLETED') payment.paidAt = existing.paidAt;
          await tx.serviceInvoicePayment.upsert({ where: { scope_squarePaymentId: { scope, squarePaymentId: payment.squarePaymentId } },
            create: { ...payment, scope, serviceInvoiceId: row.id }, update: payment });
        }
        await tx.serviceInvoiceRequest.deleteMany({ where: { serviceInvoiceId: row.id } });
        if (projection.requests.length) await tx.serviceInvoiceRequest.createMany({ data: projection.requests.map(r => ({ ...r, serviceInvoiceId: row.id })) });
        await tx.serviceInvoice.update({ where: { id: row.id }, data: { ...projection.data,
          billingAgreementId: agreement?.id || null, associationMethod: agreement ? current.associationMethod === 'MANUAL' ? 'MANUAL' : 'REFERENCE' : null,
          reviewReason: [projection.data.reviewReason, associationIssue].filter(Boolean).join(',') || null,
          lastSyncedAt: now(), lastSyncError: null, leaseToken: null, leaseUntil: null } });
      });
    } catch (error) {
      await prisma.serviceInvoice.updateMany({ where: { id: row.id, leaseToken }, data: { lastSyncError: 'INVOICE_SYNC_FAILED', leaseToken: null, leaseUntil: null } });
      throw error;
    }
  }
  async function processEvent(job) {
    if (job.billingScope !== scope) throw Error('Billing scope mismatch');
    await syncInvoice(job.squareInvoiceId, job);
  }
  async function scanLocation(locationId, shouldStop = () => false) {
    const key = { scope_squareLocationId: { scope, squareLocationId: locationId } };
    const row = await prisma.serviceBillingSync.upsert({ where: key, create: { scope, squareLocationId: locationId }, update: {} });
    const leaseToken = randomUUID();
    const claimed = await prisma.serviceBillingSync.updateMany({ where: { id: row.id, nextRunAt: { lte: now() }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now() } }] }, data: { leaseToken, leaseUntil: new Date(+now() + LEASE_MS) } });
    if (!claimed.count) return;
    const job = await prisma.serviceBillingSync.findUnique({ where: key });
    try {
      const page = await reader.list(locationId, job.cursor);
      if (!Array.isArray(page.invoices) || page.invoices.length > 20 || (page.cursor && (typeof page.cursor !== 'string' || page.cursor === job.cursor))) throw Error('Invalid invoice page');
      for (const invoice of page.invoices) {
        if (shouldStop()) throw Error('Stopping');
        if (invoice.locationId !== locationId) throw Error('Wrong list location');
        const renewed = await prisma.serviceBillingSync.updateMany({ where: { id: job.id, leaseToken, leaseUntil: { gt: now() } }, data: { leaseUntil: new Date(+now() + LEASE_MS) } });
        if (!renewed.count) throw Error('Scan lease lost');
        await syncInvoice(invoice.id);
      }
      const completed = !page.cursor;
      await prisma.serviceBillingSync.updateMany({ where: { id: job.id, leaseToken, leaseUntil: { gt: now() } }, data: {
        cursor: page.cursor || null, scanStartedAt: completed ? null : job.scanStartedAt || now(),
        ...(completed ? { lastCompletedAt: now() } : {}), nextRunAt: new Date(+now() + (completed ? 86400000 : 15000)),
        tries: 0, lastError: null, leaseToken: null, leaseUntil: null } });
    } catch (error) {
      await prisma.serviceBillingSync.updateMany({ where: { id: job.id, leaseToken }, data: {
        ...(error.statusCode === 400 ? { cursor: null, scanStartedAt: null } : {}),
        tries: { increment: 1 }, lastError: 'SCAN_INCOMPLETE', nextRunAt: new Date(+now() + Math.max(retryDelay(job.tries), Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : 0)), leaseToken: null, leaseUntil: null } });
    }
  }
  async function tick(shouldStop = () => false) {
    for (const location of config.locations) { if (shouldStop()) return; await scanLocation(location, shouldStop); }
  }
  async function requireAdmin(operatorId) {
    const actor = await prisma.user.findUnique({ where: { id: operatorId }, select: { id: true, isAdmin: true, isActive: true } });
    if (!actor?.isAdmin || !actor.isActive) throw new PaymentError('Administrator required.', 403);
  }
  async function requestReconciliation(operatorId) {
    await requireAdmin(operatorId);
    for (const locationId of config.locations) await prisma.serviceBillingSync.upsert({ where: { scope_squareLocationId: { scope, squareLocationId: locationId } },
      create: { scope, squareLocationId: locationId }, update: { nextRunAt: now() } });
    // REVIEW includes exhausted existing event retries; no money is executed.
    await prisma.squareWebhookEvent.updateMany({ where: { billingScope: scope, state: 'REVIEW' }, data: { state: 'RETRYABLE', nextRunAt: now(), tries: 0 } });
    return { queued: true };
  }
  async function register(operatorId, input) {
    await requireAdmin(operatorId);
    const { customerId, squareCustomerId, squareLocationId, internalAgreementReference, serviceName, currency, billingStartDate, expectationTimezone, expectedInvoiceBy } = input;
    if (!Number.isInteger(customerId) || !identifier(squareCustomerId) || !config.locations.includes(squareLocationId) ||
        !/^[A-Z0-9_-]{1,64}$/.test(internalAgreementReference || '') || typeof serviceName !== 'string' || !serviceName.trim() || serviceName.length > 191 ||
        !/^[A-Z]{3}$/.test(currency || '') || !calendarDate(billingStartDate) || !calendarDate(expectedInvoiceBy) || expectedInvoiceBy < billingStartDate ||
        !/^\d{1,15}$/.test(String(input.monthlyAmountCents)) || (input.serviceDescription != null && (typeof input.serviceDescription !== 'string' || input.serviceDescription.length > 4000))) throw new PaymentError('Invalid agreement fields.', 400);
    try { localDate(now(), expectationTimezone); } catch { throw new PaymentError('Invalid expectation timezone.', 400); }
    return prisma.$transaction(async tx => {
      const mapping = await tx.squareBillingCustomer.upsert({ where: { scope_squareCustomerId: { scope, squareCustomerId } }, create: { customerId, scope, squareCustomerId }, update: {} });
      if (mapping.customerId !== customerId) throw new PaymentError('Square customer already mapped to another customer.', 409);
      return tx.serviceBillingAgreement.create({ data: { customerMappingId: mapping.id, squareLocationId, internalAgreementReference,
        serviceName, serviceDescription: input.serviceDescription || null, currency, monthlyAmountCents: BigInt(input.monthlyAmountCents),
        billingStartDate, expectationTimezone, expectedInvoiceBy, recordedBy: operatorId } });
    });
  }
  async function associate(operatorId, invoiceId, agreementId) {
    await requireAdmin(operatorId);
    return prisma.$transaction(async tx => {
      // Serialize against sync's final write without network calls inside the transaction.
      await tx.$queryRaw`SELECT id FROM ServiceInvoice WHERE id = ${invoiceId} FOR UPDATE`;
      const invoice = await tx.serviceInvoice.findUnique({ where: { id: invoiceId } });
      const agreement = await tx.serviceBillingAgreement.findUnique({ where: { id: agreementId }, include: { customerMapping: true } });
      if (!invoice || !agreement || invoice.scope !== scope || agreement.customerMapping.scope !== scope ||
          invoice.squareCustomerId !== agreement.customerMapping.squareCustomerId || invoice.squareLocationId !== agreement.squareLocationId) throw new PaymentError('Invoice recipient/account/location mismatch.', 409);
      return tx.serviceInvoice.update({ where: { id: invoiceId }, data: { billingAgreementId: agreementId, associationMethod: 'MANUAL', associatedBy: operatorId,
        reviewReason: 'MANUAL_ASSOCIATION_RECONCILE', lastSyncError: 'RECONCILIATION_REQUIRED' } });
    });
  }
  async function endAgreement(operatorId, id, reason) {
    await requireAdmin(operatorId);
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 4000) throw new PaymentError('Manual end reason required.', 400);
    const result = await prisma.serviceBillingAgreement.updateMany({ where: { id, customerMapping: { scope }, locallyRecordedStatus: 'ACTIVE' }, data: {
      locallyRecordedStatus: 'MANUALLY_ENDED', manuallyEndedAt: now(), manuallyEndedReason: reason, endedBy: operatorId } });
    if (!result.count) throw new PaymentError('Active agreement not found.', 404);
    return { recorded: true };
  }
  async function setExpectation(operatorId, id, date) {
    await requireAdmin(operatorId);
    if (!calendarDate(date)) throw new PaymentError('Expected invoice date must be YYYY-MM-DD.', 400);
    return prisma.serviceBillingAgreement.updateMany({ where: { id, customerMapping: { scope } }, data: { expectedInvoiceBy: date } });
  }
  async function report(operatorId, overdueOnly = false) {
    await requireAdmin(operatorId);
    const [mappings, syncs, failures, unmatched, pendingEvents] = await Promise.all([
      prisma.squareBillingCustomer.findMany({ where: { scope }, include: { customer: { select: { id: true, name: true } }, agreements: { include: { invoices: { include: { requests: true, payments: true } } } } }, orderBy: { customerId: 'asc' } }),
      prisma.serviceBillingSync.findMany({ where: { scope } }),
      prisma.squareWebhookEvent.findMany({ where: { billingScope: scope, eventType: 'invoice.scheduled_charge_failed' }, select: { id: true, squareInvoiceId: true, occurredAt: true, state: true }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] }),
      prisma.serviceInvoice.findMany({ where: { scope, billingAgreementId: null }, include: { requests: true, payments: true }, orderBy: { id: 'asc' } }),
      prisma.squareWebhookEvent.count({ where: { billingScope: scope, state: { not: 'PROCESSED' } } }),
    ]);
    const customers = new Map();
    for (const mapping of mappings) {
      let customer = customers.get(mapping.customerId);
      if (!customer) { customer = { customerId: mapping.customerId, name: mapping.customer.name, agreements: [] }; customers.set(mapping.customerId, customer); }
      for (const a of mapping.agreements) {
        const sync = syncs.find(s => s.squareLocationId === a.squareLocationId);
        const syncWarning = pendingEvents > 0 || !sync?.lastCompletedAt || sync.lastError || sync.cursor || +now() - +sync.lastCompletedAt > config.staleMs;
        // A local expected date is an administrative reminder, never a fabricated debt.
        const today = localDate(now(), a.expectationTimezone);
        const relevant = a.invoices.filter(i => i.invoiceDate && i.squareInvoiceStatus !== 'DRAFT' && i.squareInvoiceStatus !== 'DELETED');
        const latestDate = relevant.map(i => localDate(i.invoiceDate, a.expectationTimezone)).sort().at(-1);
        let expected = a.expectedInvoiceBy;
        if (latestDate && latestDate >= expected) {
          const d = new Date(`${latestDate}T00:00:00Z`), day = Number(a.expectedInvoiceBy.slice(8));
          d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
          const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
          d.setUTCDate(Math.min(day, end)); expected = d.toISOString().slice(0, 10);
        }
        const missingExpectedInvoice = a.locallyRecordedStatus === 'ACTIVE' && today > expected;
        const invoices = a.invoices.map(i => invoiceReport(i, failures.filter(f => f.squareInvoiceId === i.squareInvoiceId), now(), config.staleMs))
          .sort((a, b) => (a.oldestOverdueDate || '9999').localeCompare(b.oldestOverdueDate || '9999') || a.id.localeCompare(b.id));
        const categories = [...new Set(invoices.flatMap(i => i.categories))];
        if (a.locallyRecordedStatus === 'MANUALLY_ENDED') categories.push('MANUALLY_ENDED_AGREEMENT');
        const requiresManualReview = Boolean(syncWarning || missingExpectedInvoice || invoices.some(i => i.reviewReasons.length));
        if (requiresManualReview && !categories.includes('RECONCILIATION_REQUIRED')) categories.push('RECONCILIATION_REQUIRED');
        customer.agreements.push({ id: a.id, serviceName: a.serviceName, internalAgreementReference: a.internalAgreementReference,
          locallyRecordedStatus: a.locallyRecordedStatus, monthlyAmountCents: a.monthlyAmountCents, currency: a.currency,
          manuallyEndedAt: a.manuallyEndedAt, expectedInvoiceBy: expected, missingExpectedInvoice,
          lastSuccessfulReconciliation: sync?.lastCompletedAt || null, synchronizationWarning: Boolean(syncWarning), requiresManualReview, categories, invoices,
          balances: balances(invoices) });
      }
    }
    let rows = [...customers.values()].map(c => {
      const invoices = c.agreements.flatMap(a => a.invoices), overdue = invoices.filter(i => i.overdueAmountCents > 0n);
      const dates = c.agreements.map(a => a.lastSuccessfulReconciliation);
      return { ...c, activeAgreements: c.agreements.filter(a => a.locallyRecordedStatus === 'ACTIVE').length,
        balances: balances(invoices), overdueInvoiceCount: overdue.length,
        oldestOverdueDate: overdue.map(i => i.oldestOverdueDate).sort()[0] || null,
        daysOverdue: Math.max(0, ...overdue.map(i => i.daysOverdue)),
        mostRecentPayment: invoices.map(i => i.mostRecentPayment).filter(Boolean).sort((a, b) => +b - +a)[0] || null,
        lastSuccessfulReconciliation: dates.every(Boolean) ? dates.sort((a, b) => +a - +b)[0] : null,
        requiresManualReview: c.agreements.some(a => a.requiresManualReview) || unmatched.some(i => mappings.some(m => m.customerId === c.customerId && m.squareCustomerId === i.squareCustomerId)),
      };
    });
    if (overdueOnly) rows = rows.filter(c => c.overdueInvoiceCount > 0);
    rows.sort((a, b) => (a.oldestOverdueDate || '9999').localeCompare(b.oldestOverdueDate || '9999') || a.customerId - b.customerId);
    return { asOf: now(), scope, moneyEncoding: 'integer minor units as decimal strings; balances grouped by currency', customers: rows, pendingWebhookEvents: pendingEvents, unmatchedInvoices: unmatched.map(i => ({ ...invoiceReport(i, failures.filter(f => f.squareInvoiceId === i.squareInvoiceId), now(), config.staleMs), squareCustomerId: i.squareCustomerId, squareLocationId: i.squareLocationId, agreementReferences: i.agreementReferences })), reconciliation: syncs.map(({ leaseToken, ...s }) => s) };
  }
  return { scope, acceptEvent, processEvent, syncInvoice, tick, scanLocation, report, register, associate, endAgreement, setExpectation, requestReconciliation, requireAdmin };
}
function balances(invoices) {
  const byCurrency = new Map();
  for (const i of invoices) {
    const key = i.currency || 'UNKNOWN';
    if (!byCurrency.has(key)) byCurrency.set(key, { currency: key, outstandingAmountCents: 0n, overdueAmountCents: 0n, overdueInvoiceCount: 0, incomplete: false });
    const b = byCurrency.get(key);
    if (i.outstandingAmountCents === null) b.incomplete = true; else b.outstandingAmountCents += i.outstandingAmountCents;
    b.overdueAmountCents += i.overdueAmountCents;
    if (i.overdueAmountCents > 0n) b.overdueInvoiceCount++;
    if (i.reviewReasons.length) b.incomplete = true;
  }
  return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}
module.exports = { makeServiceBilling };
