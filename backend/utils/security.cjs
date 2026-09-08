// utils/security.cjs
const crypto = require("crypto");
const { getClientIp } = require("./client-ip.cjs");

function hash(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function getUserAgent(req) {
  return req.headers["user-agent"] || "";
}

function normalizeIp(ip) {
  if (!ip) return "";

  if (ip === "::1") return "127.0.0.1";

  if (ip.startsWith("::ffff:")) {
    return ip.replace("::ffff:", "");
  }

  return ip;
}

module.exports = { hash, normalizeIp, getClientIp, getUserAgent };
