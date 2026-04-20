//new version
const crypto = require("crypto");
const bcrypt = require("bcrypt");

function generateOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

async function hashOtp(code) {
  return bcrypt.hash(code, 10);
}

async function compareOtp(code, hash) {
  return bcrypt.compare(code, hash);
}

function generateSid(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

module.exports = {
  generateOtp,
  hashOtp,
  compareOtp,
  generateSid,
};