const MIN_CENTS = 500;
const MAX_CENTS = 1_000_000; // Deliberate self-service ceiling: USD 10,000.
class PaymentError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}
function parseAmount(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,5})(\.\d{1,2})?$/.test(value)) {
    throw new PaymentError('Use a USD decimal amount with at most two decimal places.', 400);
  }
  const [dollars, fraction = ''] = value.split('.');
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents < MIN_CENTS || cents > MAX_CENTS) {
    throw new PaymentError('Payment must be between $5.00 and $10,000.00.', 400);
  }
  return cents;
}
function outcome(status) {
  if (status === 'COMPLETED') return 'COMPLETED';
  if (status === 'FAILED' || status === 'CANCELED') return 'FAILED';
  if (status === 'APPROVED' || status === 'PENDING') return 'PENDING';
  return 'UNKNOWN';
}
const identifier = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
function publicAttempt(attempt) {
  return attempt && { id: attempt.id, amountCents: attempt.amount, currency: 'USD', state: attempt.state };
}
module.exports = { parseAmount, outcome, PaymentError, identifier, publicAttempt };
