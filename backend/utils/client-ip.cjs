function getClientIp(req) {
  // Express applies app's trust-proxy policy, walking X-Forwarded-For from
  // the socket toward the client. Never bypass it with raw forwarding headers.
  return req.ip || req.socket?.remoteAddress || "unknown";
}

module.exports = { getClientIp };
