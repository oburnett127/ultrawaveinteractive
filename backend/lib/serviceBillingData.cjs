// Pure projections. Money remains bigint internally and decimal strings in JSON.
const INVOICE_EVENTS = new Set(['created', 'published', 'updated', 'payment_made', 'scheduled_charge_failed', 'canceled', 'refunded', 'deleted'].map(x => `invoice.${x}`));
const identifier = v => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const calendarDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
function localDate(now, timezone) {
  if (!timezone) throw Error('Missing timezone');
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function money(m, currency) {
  if (!m || m.amount == null || !/^[A-Z]{3}$/.test(m.currency) || (currency && m.currency !== currency)) return null;
  if (typeof m.amount === 'number' && !Number.isSafeInteger(m.amount)) return null;
  try { const n = BigInt(m.amount); return n >= 0n && n <= 9223372036854775807n ? n : null; } catch { return null; }
}
function references(title) { return [...new Set((title || '').match(/\[UW:[A-Z0-9_-]{1,64}\]/g) || [])].map(x => x.slice(4, -1)); }
function chooseAgreement(invoice, agreements) {
  const refs = references(invoice.title);
  const candidates = agreements.filter(a => refs.includes(a.internalAgreementReference) &&
    a.squareLocationId === invoice.locationId && a.customerMapping.squareCustomerId === invoice.primaryRecipient?.customerId);
  return refs.length === 1 && candidates.length === 1 ? candidates[0] : null;
}
function projectInvoice(invoice, order, payments) {
  const currency = order?.totalMoney?.currency || invoice.paymentRequests?.[0]?.computedAmountMoney?.currency || null;
  const issues = [];
  const requests = (invoice.paymentRequests || []).map((r, i) => {
    const amountCents = money(r.computedAmountMoney, currency), completedAmountCents = money(r.totalCompletedAmountMoney, currency);
    if (!identifier(r.uid) || !calendarDate(r.dueDate) || amountCents === null || completedAmountCents === null || completedAmountCents > amountCents) issues.push('REQUEST_DATA');
    return { squareRequestId: identifier(r.uid) ? r.uid : `unknown-${i}`, requestType: r.requestType || null,
      dueDate: calendarDate(r.dueDate) ? r.dueDate : null, currency, amountCents, completedAmountCents };
  });
  if (!requests.length || new Set(requests.map(r => r.squareRequestId)).size !== requests.length) issues.push('REQUEST_DATA');
  try { localDate(new Date(), invoice.timezone); } catch { issues.push('TIMEZONE'); }
  const total = requests.every(r => r.amountCents !== null) && requests.length ? requests.reduce((n, r) => n + r.amountCents, 0n) : null;
  const completed = requests.every(r => r.completedAmountCents !== null) && requests.length ? requests.reduce((n, r) => n + r.completedAmountCents, 0n) : null;
  if (!order || money(order.totalMoney, currency) !== total) issues.push('ORDER_TOTAL');
  const refunded = payments.some(p => p.refundedAmountCents > 0n) || ['REFUNDED', 'PARTIALLY_REFUNDED'].includes(invoice.status);
  if (refunded) issues.push('REFUND_OBLIGATION');
  const collected = payments.filter(p => p.paymentStatus === 'COMPLETED').reduce((n, p) => n + p.amountCents, 0n);
  // Cash rounding/tips/external recorded payments can differ; never guess allocation.
  if (completed !== null && collected !== completed) issues.push('PAYMENT_TOTAL');
  const collectible = ['UNPAID', 'PARTIALLY_PAID', 'PAYMENT_PENDING'].includes(invoice.status);
  if (!['DRAFT', 'SCHEDULED', 'UNPAID', 'PARTIALLY_PAID', 'PAYMENT_PENDING', 'PAID', 'CANCELED', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(invoice.status)) issues.push('STATUS');
  if (invoice.status === 'PAID' && total !== completed) issues.push('PAID_TOTAL');
  const outstanding = refunded || total === null || completed === null ? null : collectible ? (total > completed ? total - completed : 0n) : 0n;
  return { requests, data: { squareCustomerId: invoice.primaryRecipient?.customerId || null,
    squareLocationId: invoice.locationId, squareOrderId: invoice.orderId || null,
    squareInvoiceNumber: invoice.invoiceNumber || null, agreementReferences: references(invoice.title),
    squareInvoiceVersion: invoice.version, squareInvoiceStatus: invoice.status,
    currency, totalAmountCents: total, completedAmountCents: completed, outstandingAmountCents: outstanding,
    invoiceDate: invoice.createdAt ? new Date(invoice.createdAt) : null, invoiceTimezone: invoice.timezone || null,
    reviewReason: [...new Set(issues)].join(',') || null } };
}
function projectPayment(p, invoice) {
  const amountCents = money(p.amountMoney), currency = p.amountMoney?.currency;
  const refundedAmountCents = p.refundedMoney ? money(p.refundedMoney, currency) : 0n;
  if (!identifier(p.id) || p.orderId !== invoice.orderId || p.locationId !== invoice.locationId || amountCents === null ||
      refundedAmountCents === null || refundedAmountCents > amountCents || !p.status || !p.updatedAt || Number.isNaN(Date.parse(p.updatedAt))) throw Error('Invalid payment');
  return { squarePaymentId: p.id, amountCents, refundedAmountCents, currency,
    paymentStatus: p.status, paymentMethodType: p.sourceType || null,
    paidAt: p.status === 'COMPLETED' ? new Date(p.cardDetails?.cardPaymentTimeline?.capturedAt || p.updatedAt) : null, squareUpdatedAt: new Date(p.updatedAt) };
}
function invoiceReport(invoice, failures, now, staleMs) {
  const categories = [], issues = invoice.reviewReason ? invoice.reviewReason.split(',') : [];
  if (invoice.lastSyncError || !invoice.lastSyncedAt || +now - +invoice.lastSyncedAt > staleMs) issues.push('SYNC_STALE');
  let today;
  try { today = localDate(now, invoice.invoiceTimezone); } catch { issues.push('TIMEZONE'); }
  let overdueAmountCents = 0n, oldestOverdueDate = null;
  const obligations = invoice.requests.map(r => {
    const outstanding = r.amountCents == null || r.completedAmountCents == null ? null : r.amountCents > r.completedAmountCents ? r.amountCents - r.completedAmountCents : 0n;
    const applicable = ['UNPAID', 'PARTIALLY_PAID', 'PAYMENT_PENDING'].includes(invoice.squareInvoiceStatus);
    const overdue = applicable && !invoice.reviewReason && today && r.dueDate && r.dueDate < today && outstanding > 0n;
    if (overdue) { overdueAmountCents += outstanding; if (!oldestOverdueDate || r.dueDate < oldestOverdueDate) oldestOverdueDate = r.dueDate; }
    return { ...r, outstandingAmountCents: outstanding, overdue: Boolean(overdue) };
  });
  if (overdueAmountCents > 0n) categories.push('OVERDUE');
  else if (invoice.outstandingAmountCents > 0n || invoice.squareInvoiceStatus === 'SCHEDULED') categories.push('UPCOMING_PAYMENT');
  else if (!issues.length) categories.push('CURRENT');
  if (invoice.squareInvoiceStatus === 'PAYMENT_PENDING' || invoice.payments.some(p => ['PENDING', 'APPROVED'].includes(p.paymentStatus))) categories.push('PAYMENT_PENDING');
  if (failures.length) categories.push('FAILED_AUTOMATIC_CHARGE');
  if (issues.length) categories.push('RECONCILIATION_REQUIRED');
  const successful = invoice.payments.filter(p => p.paymentStatus === 'COMPLETED' && p.paidAt).sort((a, b) => +b.paidAt - +a.paidAt);
  return { id: invoice.id, squareInvoiceId: invoice.squareInvoiceId, squareInvoiceNumber: invoice.squareInvoiceNumber,
    squareInvoiceStatus: invoice.squareInvoiceStatus, currency: invoice.currency, totalAmountCents: invoice.totalAmountCents,
    completedAmountCents: invoice.completedAmountCents, outstandingAmountCents: invoice.outstandingAmountCents,
    overdueAmountCents, oldestOverdueDate, daysOverdue: oldestOverdueDate ? Math.round((Date.parse(today) - Date.parse(oldestOverdueDate)) / 86400000) : 0,
    collectedAmountCents: successful.reduce((n, p) => n + p.amountCents - p.refundedAmountCents, 0n),
    mostRecentPayment: successful[0]?.paidAt || null, categories, reviewReasons: [...new Set(issues)],
    lastSyncedAt: invoice.lastSyncedAt, unresolvedFailedCharge: failures.length > 0 && invoice.outstandingAmountCents > 0n, failedCharges: failures, obligations, payments: invoice.payments };
}
module.exports = { INVOICE_EVENTS, identifier, calendarDate, localDate, money, references, chooseAgreement, projectInvoice, projectPayment, invoiceReport };
