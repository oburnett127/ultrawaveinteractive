const { billingConfig, makeBillingReader } = require('./serviceBillingSquare.cjs');
const { makeServiceBilling } = require('./serviceBilling.cjs');
const config = billingConfig();
const billing = config ? makeServiceBilling({ prisma: require('./prisma.cjs'), config, reader: makeBillingReader(config) }) : null;
module.exports = { billing };
