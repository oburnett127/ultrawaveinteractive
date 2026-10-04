const { SquareClient, SquareEnvironment } = require('square');
const { providerFetch } = require('./providerFetch.cjs');
const options = Object.freeze({ timeoutInSeconds: 20, maxRetries: 0, version: '2026-05-20' });
function billingConfig(env = process.env) {
  if (env.SERVICE_BILLING_ENABLED !== 'true') return null;
  const environment = env.SERVICE_BILLING_ENVIRONMENT;
  const merchantId = env.SERVICE_BILLING_MERCHANT_ID;
  const locations = [...new Set((env.SERVICE_BILLING_LOCATION_IDS || '').split(',').map(s => s.trim()).filter(Boolean))];
  const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
  if (!['production', 'sandbox'].includes(environment) || !id(merchantId) || !locations.length || locations.some(l => !id(l)) || !env.SERVICE_BILLING_ACCESS_TOKEN) throw Error('Invalid service billing configuration');
  return { environment, merchantId, locations, scope: `${environment}:${merchantId}`, staleMs: 36 * 3600000 };
}
function makeBillingReader(config, token = process.env.SERVICE_BILLING_ACCESS_TOKEN, fetch = providerFetch(20000)) {
  let blockedUntil = 0;
  const guardedFetch = async (...args) => {
    const response = await fetch(...args);
    if (response.status === 429) {
      const value = response.headers.get('retry-after');
      const delay = value && /^\d+$/.test(value) ? Number(value) * 1000 : value ? Date.parse(value) - Date.now() : 15000;
      blockedUntil = Date.now() + (Number.isFinite(delay) ? Math.max(15000, delay) : 15000);
    }
    return response;
  };
  const client = new SquareClient({ token, environment: config.environment === 'sandbox' ? SquareEnvironment.Sandbox : SquareEnvironment.Production, fetch: guardedFetch });
  let identityCheck;
  async function verifyAccount() {
    if (!identityCheck) identityCheck = client.merchants.get({ merchantId: 'me' }, options).then(r => {
      if (r.errors?.length || r.merchant?.id !== config.merchantId) throw Error('Billing merchant mismatch');
    }).catch(error => { identityCheck = null; throw error; });
    await identityCheck;
  }
  // Capability boundary: no writable SDK resources escape this module.
  const capabilities = {
    async invoice(invoiceId) { await verifyAccount(); const r = await client.invoices.get({ invoiceId }, options); if (r.errors?.length || !r.invoice) throw Error('Invoice response incomplete'); return r.invoice; },
    async order(orderId) { await verifyAccount(); const r = await client.orders.get({ orderId }, options); if (r.errors?.length || !r.order) throw Error('Order response incomplete'); return r.order; },
    async payment(paymentId) { await verifyAccount(); const r = await client.payments.get({ paymentId }, options); if (r.errors?.length || !r.payment) throw Error('Payment response incomplete'); return r.payment; },
    async list(locationId, cursor) {
      await verifyAccount();
      const page = await client.invoices.list({ locationId, cursor: cursor || undefined, limit: 20 }, options);
      if (!page.response || page.response.errors?.length || !Array.isArray(page.data)) throw Error('Invoice page incomplete');
      return { invoices: page.data, cursor: page.response.cursor || null };
    },
  };
  return Object.freeze(Object.fromEntries(Object.entries(capabilities).map(([name, read]) => [name, async (...args) => {
    if (Date.now() < blockedUntil) throw Object.assign(Error('Billing reader rate limited'), { retryAfterMs: blockedUntil - Date.now() });
    try { return await read(...args); }
    catch (error) { if (Date.now() < blockedUntil) error.retryAfterMs = blockedUntil - Date.now(); throw error; }
  }])));
}
module.exports = { billingConfig, makeBillingReader };
