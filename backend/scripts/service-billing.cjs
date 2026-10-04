// Trusted operator shell only. No remote/customer mutation endpoint.
const fs = require('node:fs');
const path = require('node:path');
if (process.env.NODE_ENV !== 'production') require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
async function main() {
  const { billing } = require('../lib/serviceBillingRuntime.cjs');
  if (!billing) throw Error('Invoice tracking is not configured');
  const [command, ...args] = process.argv.slice(2);
  const operatorId = Number(process.env.BILLING_OPERATOR_ID);
  if (!Number.isSafeInteger(operatorId) || operatorId < 1) throw Error('BILLING_OPERATOR_ID is required');
  await billing.requireAdmin(operatorId);
  let result;
  switch (command) {
    case 'register': result = await billing.register(operatorId, JSON.parse(fs.readFileSync(args[0], 'utf8'))); break;
    case 'associate': result = await billing.associate(operatorId, args[0], args[1]); break;
    case 'record-ended': result = await billing.endAgreement(operatorId, args[0], args.slice(1).join(' ')); break;
    case 'expect': result = await billing.setExpectation(operatorId, args[0], args[1]); break;
    case 'reconcile': result = await billing.requestReconciliation(operatorId); break;
    case 'step': await billing.tick(); result = { stepCompleted: true, instruction: 'Inspect report reconciliation.lastError and cursor; a step is not proof of a complete scan.' }; break;
    case 'invoice': await billing.syncInvoice(args[0]); result = { reconciled: true }; break;
    case 'report': result = await billing.report(operatorId, args[0] === '--overdue'); break;
    default: throw Error('Usage: register FILE | associate LOCAL_INVOICE_ID AGREEMENT_ID | record-ended AGREEMENT_ID REASON | expect AGREEMENT_ID YYYY-MM-DD | reconcile | step | invoice SQUARE_INVOICE_ID | report [--overdue]');
  }
  process.stdout.write(JSON.stringify(result, (_key, value) => typeof value === 'bigint' ? value.toString() : value, 2) + '\n');
}
if (require.main === module) main().catch(() => {
  // Do not print Prisma/provider errors containing credentials, payloads or SQL.
  console.error('Billing operation failed. Check command arguments, administrator identity, configuration and reconciliation status.'); process.exitCode = 1;
}).finally(async () => { await require('../lib/prisma.cjs').$disconnect(); });
module.exports = { main };
