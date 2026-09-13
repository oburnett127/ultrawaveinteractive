// Synthetic inputs only. No provider is contacted by configuration tests.
module.exports = () => ({
  NODE_ENV: 'production', PORT: '8080', DATABASE_URL: 'mysql://test:synthetic@mysql:3306/release_test',
  REDIS_URL: 'redis://redis:6379/0', JWT_SECRET: 'synthetic-only-jwt-material-32-bytes',
  RECAPTCHA_SECRET_KEY: 'synthetic-recaptcha', RECAPTCHA_ALLOWED_HOSTNAMES: 'ultrawaveinteractive.com,www.ultrawaveinteractive.com',
  RESEND_API_KEY: 'synthetic-resend', EMAIL_FROM: 'sender@example.test', SALES_TEAM_EMAIL: 'sales@example.test',
  SQUARE_ACCESS_TOKEN: 'synthetic-square', SQUARE_WEBHOOK_SIGNATURE_KEY: 'synthetic-webhook', PAYMENT_DATA_KEY: 'ab'.repeat(32),
  OPENAI_API_KEY: 'synthetic-openai', LEADS_API_TOKEN: 'synthetic-leads', FRONTEND_URL: 'https://ultrawaveinteractive.com',
});
