//new version
const bcrypt = require("bcrypt");
const { requirePassword } = require("./passwordPolicy.cjs");

async function hashPassword(password) {
  return bcrypt.hash(requirePassword(password, { newPassword: true }), 12);
}

async function comparePassword(password, hash) {
  return bcrypt.compare(requirePassword(password), hash);
}

module.exports = {
  hashPassword,
  comparePassword,
};