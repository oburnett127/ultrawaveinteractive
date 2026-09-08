const { getClientIp } = require("../utils/client-ip.cjs");

module.exports = function installCloudflareNormalization(app) {
  app.use((req, res, next) => {
    // ---------------------------------------------
    // ☁️ Real client IP (Cloudflare → proxy → Express)
    // ---------------------------------------------
    req.realIp = getClientIp(req);

    // ---------------------------------------------
    // 🌐 Original protocol (https behind proxy)
    // ---------------------------------------------
    req.realProtocol =
      req.headers["x-forwarded-proto"] || req.protocol;

    // ---------------------------------------------
    // Unverified metadata for diagnostics only, never authentication or limits.
    // ---------------------------------------------
    req.cf = {
      ray: req.headers["cf-ray"],
      country: req.headers["cf-ipcountry"],
      colo: req.headers["cf-colo"],
    };

    next();
  });
};
