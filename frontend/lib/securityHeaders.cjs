// Static Next pages embed hydration scripts; inline scripts/styles are required
// by the existing ISR architecture. No production unsafe-eval or wildcard origins.
function securityHeaders() {
  const csp = [
    "default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'",
    "script-src 'self' 'unsafe-inline'" +
    (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "") +
    " https://web.squarecdn.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://web.squarecdn.com",
    "font-src 'self' https://fonts.gstatic.com https://square-fonts-production-f.squarecdn.com https://d1g145x70srn7h.cloudfront.net",
    "img-src 'self' data: https://www.google.com https://www.gstatic.com https://web.squarecdn.com",
    "connect-src 'self' https://web.squarecdn.com https://pci-connect.squareup.com https://o160250.ingest.sentry.io https://www.google.com/recaptcha/",
    "frame-src https://web.squarecdn.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
    "worker-src 'self'", "form-action 'self'",
  ].join('; ');
  return [
    {key:'Content-Security-Policy',value:csp},
    {key:'X-Frame-Options',value:'DENY'},
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
    {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=(), payment=(self "https://web.squarecdn.com")'},
    ...(process.env.NODE_ENV === 'production' ? [{key:'Strict-Transport-Security',value:'max-age=31536000'}] : []),
  ];
}
module.exports = { securityHeaders };
