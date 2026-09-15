const bcrypt = require("bcrypt");
const { requirePassword } = require("./passwordPolicy.cjs");

const PASSWORD_ROUNDS = 12;
// Public, purpose-generated dummy work; never a real account credential.
const DUMMY_PASSWORD_HASH = '$2b$12$0l2tcx0xi1/E5lZFh0LMFuVffgdWHTYpujSIKHPLV4XD09YqoP9oq';

async function hashPassword(password) {
  return bcrypt.hash(requirePassword(password, { newPassword: true }), PASSWORD_ROUNDS);
}

async function comparePassword(password, hash) {
  return bcrypt.compare(requirePassword(password), hash);
}

module.exports = {
  PASSWORD_ROUNDS,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  comparePassword,
};