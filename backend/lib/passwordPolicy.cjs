// Registration's existing composition policy, bounded by bcrypt's UTF-8 input limit.
const { SecurityError } = require('./securityInput.cjs');
const PASSWORD_MESSAGE = 'Password must be at least 8 characters, include a letter, number, and symbol, and use at most 72 UTF-8 bytes.';
function supportedPassword(password) {
  return typeof password === 'string' && password.length > 0 && Buffer.byteLength(password, 'utf8') <= 72;
}
function validatePassword(password) {
  return supportedPassword(password) && password.length >= 8 && /[A-Za-z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);
}
function requirePassword(password, { newPassword = false } = {}) {
  if (!(newPassword ? validatePassword(password) : supportedPassword(password))) throw new SecurityError(newPassword ? PASSWORD_MESSAGE : 'Invalid password.');
  return password;
}
module.exports = { supportedPassword, validatePassword, requirePassword, PASSWORD_MESSAGE };
