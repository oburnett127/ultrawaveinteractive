const helmet = require("helmet");

module.exports = function installCsp(app) {
  const isProd = process.env.NODE_ENV === "production";
  const reportOnly = process.env.CSP_REPORT_ONLY !== "false";

  app.use((req, res, next) => {
    if (!isProd) {
      return helmet({
        contentSecurityPolicy: false,
        crossOriginEmbedderPolicy: false,
        referrerPolicy: {
          policy: "no-referrer-when-downgrade",
        },
        noSniff: true,
        permittedCrossDomainPolicies: {
          permittedPolicies: "none",
        },
      })(req, res, next);
    }

    const directives = {
      "default-src": ["'self'"],
      "base-uri": ["'self'"],
      "object-src": ["'none'"],
      "frame-ancestors": ["'self'"],
      "form-action": ["'self'"],

     "script-src": [
        "'self'",
        "blob:",
        "https://www.google.com",
        "https://www.gstatic.com",
        "https://sandbox.web.squarecdn.com",
        "https://web.squarecdn.com",
      ],

      "script-src-elem": [
        "'self'",
        "https://www.google.com",
        "https://www.gstatic.com",
        "https://sandbox.web.squarecdn.com",
        "https://web.squarecdn.com",
      ],

      "script-src-attr": ["'none'"],

      "connect-src": [
        "'self'",
        "https://www.google.com",
        "https://www.gstatic.com",
        "https://sandbox.web.squarecdn.com",
        "https://web.squarecdn.com",
        "https://*.squareup.com",
        "https://*.squareupsandbox.com",
      ],

      "style-src": [
        "'self'",
        "'unsafe-inline'",
        "https://fonts.googleapis.com",
      ],

      "img-src": [
        "'self'",
        "data:",
        "blob:",
        "https://www.google.com",
        "https://www.gstatic.com",
        "https://*.squareup.com",
        "https://*.squareupsandbox.com",
        "https://web.squarecdn.com",
        "https://sandbox.web.squarecdn.com",
      ],

      "font-src": [
        "'self'",
        "data:",
        "https://fonts.gstatic.com",
      ],

      "frame-src": [
        "'self'",
        "https://www.google.com",
        "https://www.gstatic.com",
        "https://*.squareup.com",
        "https://*.squareupsandbox.com",
        "https://web.squarecdn.com",
        "https://sandbox.web.squarecdn.com",
      ],

      "worker-src": ["'self'", "blob:"],
      "manifest-src": ["'self'"],
      "media-src": ["'self'"],

      "upgrade-insecure-requests": [],
    };

    return helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives,
        reportOnly,
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: {
        policy: "no-referrer-when-downgrade",
      },
      noSniff: true,
      permittedCrossDomainPolicies: {
        permittedPolicies: "none",
      },
    })(req, res, next);
  });
};