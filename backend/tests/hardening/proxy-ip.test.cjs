const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const { getClientIp } = require("../../utils/client-ip.cjs");
const security = require("../../utils/security.cjs");
const installNormalization = require("../../lib/cloudflareNormalize.cjs");

function request(trust, headers = {}, remoteAddress = "192.0.2.10") {
  const app = express();
  app.set("trust proxy", trust);
  const req = Object.create(app.request);
  req.socket = { remoteAddress };
  req.headers = headers;
  return req;
}

test("untrusted socket ignores spoofed CF and XFF headers", () => {
  const req = request(false, { "cf-connecting-ip": "203.0.113.66", "x-forwarded-for": "198.51.100.99" });
  assert.equal(getClientIp(req), "192.0.2.10");
  assert.equal(security.getClientIp(req), "192.0.2.10");
});

test("existing one-hop policy selects nearest forwarded hop, never CF or leftmost XFF", () => {
  const req = request(1, { "cf-connecting-ip": "203.0.113.66", "x-forwarded-for": "198.51.100.99, 198.51.100.20" });
  assert.equal(getClientIp(req), "198.51.100.20");
  req.headers["cf-connecting-ip"] = "203.0.113.77";
  assert.equal(getClientIp(req), "198.51.100.20");
});

test("CF header alone cannot override the socket", () => {
  assert.equal(getClientIp(request(1, { "cf-connecting-ip": "203.0.113.66" })), "192.0.2.10");
});

test("one-hop policy still requires origin restriction: direct single XFF remains trusted", () => {
  // Deliberate boundary test: do not claim this containment authenticates ingress.
  assert.equal(getClientIp(request(1, { "x-forwarded-for": "198.51.100.99" })), "198.51.100.99");
});

test("an explicit trusted-network policy rejects forwarding from other sockets", () => {
  assert.equal(getClientIp(request("10.0.0.0/8", { "x-forwarded-for": "198.51.100.99" })), "192.0.2.10");
});

test("normalization uses Express IP and preserves existing protocol behavior", () => {
  let middleware;
  installNormalization({ use(fn) { middleware = fn; } });
  const req = request(false, { "cf-connecting-ip": "203.0.113.66", "x-forwarded-for": "198.51.100.99", "x-forwarded-proto": "https" });
  let next = false;
  middleware(req, {}, () => { next = true; });
  assert.equal(next, true);
  assert.equal(req.realIp, "192.0.2.10");
  assert.equal(req.realProtocol, "https");
});

test("non-Express fallback never trusts forwarding headers or realIp", () => {
  assert.equal(getClientIp({ headers: { "cf-connecting-ip": "spoof" }, realIp: "spoof", socket: { remoteAddress: "192.0.2.30" } }), "192.0.2.30");
  assert.equal(getClientIp({ headers: { "x-forwarded-for": "spoof" } }), "unknown");
});

test("app preserves existing trust policy and uses the canonical helper", () => {
  const source = fs.readFileSync(path.resolve(__dirname, "../../app.cjs"), "utf8");
  assert.match(source, /app.set\("trust proxy", 1\)/);
  assert.match(source, /require\("\.\/utils\/client-ip.cjs"\)/);
  assert.doesNotMatch(source, /req.headers\["(?:cf-connecting-ip|x-forwarded-for)"\]/);
});
