const test = require('node:test');
const assert = require('node:assert/strict');
const { projectInvoice, projectPayment, invoiceReport, chooseAgreement, localDate, money } = require('../../lib/serviceBillingData.cjs');
const moneyOf = amount => ({ amount: BigInt(amount), currency: 'USD' });
function fixture(status = 'UNPAID', completed = 0, dueDate = '2026-03-31') {
  const invoice = { id: 'inv', version: 1, status, locationId: 'loc', orderId: 'order', timezone: 'America/Chicago',
    primaryRecipient: { customerId: 'customer' }, paymentRequests: [{ uid: 'req', dueDate, computedAmountMoney: moneyOf(20000), totalCompletedAmountMoney: moneyOf(completed) }] };
  const payments = completed ? [{ squarePaymentId: 'p', paymentStatus: 'COMPLETED', amountCents: BigInt(completed), refundedAmountCents: 0n, paidAt: new Date('2026-05-01') }] : [];
  const projection = projectInvoice(invoice, { totalMoney: moneyOf(20000) }, payments);
  const row = { ...projection.data, requests: projection.requests, payments, lastSyncedAt: new Date('2026-05-02T00:00:00Z') };
  return { invoice, row, payments };
}
const report = row => invoiceReport(row, [], new Date('2026-05-02T00:00:00Z'), 36 * 3600000);
test('multiple unpaid months survive a successful May payment, including partial balances', () => {
  const march = report(fixture().row), april = report(fixture('UNPAID', 0, '2026-04-30').row), may = report(fixture('PAID', 20000, '2026-05-31').row);
  assert.equal(march.overdueAmountCents + april.overdueAmountCents + may.overdueAmountCents, 40000n);
  assert.equal(report(fixture('PARTIALLY_PAID', 7500).row).overdueAmountCents, 12500n);
});
test('paid and canceled invoices are never collectible overdue; pending is not collected', () => {
  for (const status of ['PAID', 'CANCELED']) assert.equal(report(fixture(status, status === 'PAID' ? 20000 : 0).row).overdueAmountCents, 0n);
  const row = fixture('PAYMENT_PENDING').row;
  row.payments = [{ paymentStatus: 'PENDING', amountCents: 20000n }];
  const r = report(row); assert.equal(r.collectedAmountCents, 0n); assert.ok(r.categories.includes('PAYMENT_PENDING')); assert.equal(r.overdueAmountCents, 20000n);
});
test('late completed payment clears overdue, preserves failure history', () => {
  const r = invoiceReport(fixture('PAID', 20000).row, [{ id: 'failed-event' }], new Date('2026-05-02'), 9999999);
  assert.equal(r.overdueAmountCents, 0n); assert.equal(r.failedCharges.length, 1); assert.ok(r.categories.includes('CURRENT')); assert.ok(r.categories.includes('FAILED_AUTOMATIC_CHARGE'));
});
test('refunds never recreate debt; ambiguous amounts require review', () => {
  for (const status of ['REFUNDED', 'PARTIALLY_REFUNDED']) {
    const { invoice, payments } = fixture(status, 20000); payments[0].refundedAmountCents = 5000n;
    const p = projectInvoice(invoice, { totalMoney: moneyOf(20000) }, payments);
    assert.equal(p.data.outstandingAmountCents, null); assert.match(p.data.reviewReason, /REFUND_OBLIGATION/);
    assert.equal(report({ ...p.data, requests: p.requests, payments }).overdueAmountCents, 0n);
  }
});
test('each installment uses its own outstanding amount and due date', () => {
  const { invoice } = fixture(); invoice.paymentRequests.push({ uid: 'future', dueDate: '2026-12-01', computedAmountMoney: moneyOf(30000), totalCompletedAmountMoney: moneyOf(0) });
  const p = projectInvoice(invoice, { totalMoney: moneyOf(50000) }, []);
  const r = report({ ...p.data, requests: p.requests, payments: [] });
  assert.equal(r.outstandingAmountCents, 50000n); assert.equal(r.overdueAmountCents, 20000n);
});
test('calendar due dates respect invoice timezone across midnight and daylight saving', () => {
  const row = fixture('UNPAID', 0, '2026-03-08').row;
  assert.equal(localDate(new Date('2026-03-09T04:59:59Z'), 'America/Chicago'), '2026-03-08');
  assert.equal(invoiceReport(row, [], new Date('2026-03-09T04:59:59Z'), 1).overdueAmountCents, 0n);
  assert.equal(invoiceReport(row, [], new Date('2026-03-09T05:00:00Z'), 1).overdueAmountCents, 20000n);
  assert.equal(invoiceReport(row, [], new Date('2026-03-09T05:00:00Z'), 1).daysOverdue, 1);
});
test('missing amounts, malformed calendar dates and timezones are reviewable', () => {
  const { invoice } = fixture(); delete invoice.paymentRequests[0].computedAmountMoney;
  invoice.paymentRequests[0].dueDate = '2026-02-30'; invoice.timezone = 'invalid';
  const p = projectInvoice(invoice, { totalMoney: moneyOf(20000) }, []);
  assert.match(p.data.reviewReason, /REQUEST_DATA/); assert.match(p.data.reviewReason, /TIMEZONE/); assert.equal(p.data.outstandingAmountCents, null);
  assert.equal(money({ amount: Number.MAX_SAFE_INTEGER + 1, currency: 'USD' }), null);
});
test('association requires exact single marker plus authoritative recipient and location', () => {
  const a = { id: 'a', internalAgreementReference: 'SITE_A', squareLocationId: 'loc', customerMapping: { squareCustomerId: 'customer' } };
  const invoice = { title: 'Service [UW:SITE_A]', locationId: 'loc', primaryRecipient: { customerId: 'customer' } };
  assert.equal(chooseAgreement(invoice, [a]).id, 'a');
  for (const changed of [{ title: 'SITE_A' }, { locationId: 'wrong' }, { primaryRecipient: { customerId: 'wrong' } }, { title: '[UW:SITE_A] [UW:SITE_B]' }]) assert.equal(chooseAgreement({ ...invoice, ...changed }, [a]), null);
  assert.equal(chooseAgreement(invoice, [a, { ...a, id: 'b' }]), null);
});
test('payment projection ignores customer mismatch and stores no card or token metadata', () => {
  const { invoice } = fixture();
  const p = projectPayment({ id: 'p', orderId: 'order', locationId: 'loc', customerId: 'different', amountMoney: moneyOf(20000), status: 'COMPLETED', updatedAt: '2026-05-01T00:00:00Z', cardDetails: { card: { last4: '1234' } }, sourceId: 'secret' }, invoice);
  assert.equal(p.amountCents, 20000n); assert.equal(p.cardDetails, undefined); assert.equal(p.sourceId, undefined);
});
