// /lib/safeLog.cjs
const crypto = require("crypto");

// // =========================
// // Mask email (j***@gmail.com)
// // =========================
// function maskEmail(email) {
//   if (!email || typeof email !== "string") return undefined;

//   const [name, domain] = email.split("@");
//   if (!name || !domain) return undefined;

//   return name[0] + "***@" + domain;
// }

// // =========================
// // Mask phone (***-***-1234)
// // =========================
// function maskPhone(phone) {
//   if (!phone || typeof phone !== "string") return undefined;

//   const digits = phone.replace(/\D/g, "");
//   if (digits.length < 4) return undefined;

//   return "***-***-" + digits.slice(-4);
// }

// =========================
// Hash (for tracking without exposing)
// =========================
function hash(value) {
  if (!value) return undefined;

  return crypto
    .createHash("sha256")
    .update(value)
    .digest("hex")
    .slice(0, 12); // shorter for logs
}

// =========================
// Main safe logger payload builder
// =========================
function safeUser(data = {}) {
  return {
    userId: data.userId,
    phoneHash: hash(data.phone),
    emailHash: data.email ? hash(data.email) : undefined,
    ipHash: hash(data.ip),
  };
}

// =========================
// Clean object (remove undefined)
// =========================
function clean(obj) {
  return Object.fromEntries(
    Object.entries(obj).filter(([_, v]) => v !== undefined)
  );
}

module.exports = {
  safeUser,
  clean,
  hash,
};