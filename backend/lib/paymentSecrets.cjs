const crypto = require('node:crypto');
class PaymentDataError extends Error {
  constructor(code, message) { super(message); this.name = 'PaymentDataError'; this.code = code; }
}
function validatePaymentDataKey() {
  const raw = process.env.PAYMENT_DATA_KEY;
  if (!raw || !/^[a-fA-F0-9]{64}$/.test(raw)) {
    throw new PaymentDataError('PAYMENT_KEY_CONFIG', 'PAYMENT_DATA_KEY must contain exactly 64 hexadecimal characters (32 random bytes).');
  }
  return Buffer.from(raw, 'hex');
}
function seal(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', validatePaymentDataKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64')).join('.');
}
function unseal(value) {
  const key = validatePaymentDataKey();
  const parts = typeof value === 'string' ? value.split('.') : [];
  const buffers = parts.map((part) => Buffer.from(part, 'base64'));
  if (parts.length !== 3 || buffers.some((part, i) => !part.length || part.toString('base64') !== parts[i]) ||
      buffers[0].length !== 12 || buffers[1].length !== 16) {
    throw new PaymentDataError('PAYMENT_CIPHERTEXT_FORMAT', 'Invalid encrypted payment envelope.');
  }
  try {
    const [iv, tag, ciphertext] = buffers;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
  } catch {
    throw new PaymentDataError('PAYMENT_CIPHERTEXT_AUTH', 'Encrypted payment data could not be authenticated or decoded.');
  }
}
module.exports = { seal, unseal, validatePaymentDataKey, PaymentDataError };
