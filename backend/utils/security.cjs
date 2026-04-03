// utils/security.cjs
const crypto = require("crypto");

function hash(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function getClientIp(req) {
  return (
    req.headers["cf-connecting-ip"] ||
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    ""
  );
}

function getUserAgent(req) {
  return req.headers["user-agent"] || "";
}

module.exports = { hash, getClientIp, getUserAgent };