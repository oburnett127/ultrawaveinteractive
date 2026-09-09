const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { operationalFields } = require("../../lib/squareWebhookLog.cjs");

function load(relative, dependencies) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "../..", relative), "utf8"), {
    module, exports: module.exports, Buffer, AbortSignal,
    process: { env: { SQUARE_WEBHOOK_SIGNATURE_KEY: "synthetic-signature-key", RESEND_API_KEY: "synthetic-mail-key" } },
    global: {},
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
  }, { filename: relative });
  return module.exports;
}

function harness({ fail, invalidSignature = false, duplicate = false } = {}) {
  const logs = [];
  const logger = Object.fromEntries(["info", "warn", "error"].map((level) => [level, (...args) => logs.push([level, ...args])]));
  const safeLog = load("lib/squareWebhookLog.cjs", { "./logger.cjs": logger });
  const { makePaymentIntegrity } = require("../../lib/paymentIntegrity.cjs");
  const { PaymentError } = require("../../lib/paymentContract.cjs");
  const failure = new Error("customer-private@example.test card-private provider-secret");
  let accepted = null;
  const service = makePaymentIntegrity({ prisma: { squareWebhookEvent: {
    create: async ({ data }) => {
      if (fail === "database") throw failure;
      if (duplicate) { accepted = data; throw Object.assign(new Error("duplicate"), { code: "P2002" }); }
      accepted = data;
    },
    findUnique: async () => accepted,
  } }, log: safeLog.logSquareWebhook });
  let handler;
  load("routes/squareWebhook.route.cjs", {
    square: { WebhooksHelper: { verifySignature: async () => { if (fail === "signature") throw failure; return !invalidSignature; } } },
    express: { Router: () => ({ post(_path, fn) { handler = fn; } }) },
    "../lib/paymentRuntime.cjs": { service },
    "../lib/paymentContract.cjs": { PaymentError },
    "../lib/squareWebhookLog.cjs": safeLog,
  });
  return { logs, async invoke(body) {
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; }, send(value) { this.body = value; return this; } };
    await handler({ headers: { "x-square-hmacsha256-signature": "synthetic" }, body: Buffer.from(typeof body === "string" ? body : JSON.stringify(body)) }, response);
    return response;
  } };
}

const event = { event_id: "event-123", type: "payment.updated", customer: "customer-private", data: { object: { payment: {
  id: "square-123", status: "COMPLETED", amount_money: { amount: 500 }, customer_id: "customer-private",
  card_details: { card: { last_4: "card-private", card_brand: "brand-private" } },
} } } };

test("allowlist ignores nested payloads and arbitrary error text", () => {
  const error = new Error("customer-private@example.test");
  error.code = "P2000";
  error.stack = "Error: customer-private@example.test\n    at update (/app/routes/squareWebhook.route.cjs:42:10)";
  const fields = operationalFields({ eventId: "event-123", eventType: "payment.updated", error, payment: event.data.object.payment, customer: "customer-private", email: "customer-private@example.test" });
  assert.deepEqual(fields, { eventId: "event-123", eventType: "payment.updated", errorType: "Error", errorCode: "P2000", locations: ["squareWebhook.route.cjs:42:10"] });
});

test("malformed identifiers and error codes cannot inject log records or payloads", () => {
  const fields = operationalFields({ eventId: "id\nFORGED", eventType: { email: "private" }, paymentId: "private@example.test", localPaymentId: "x".repeat(129), error: { name: "private", code: "private", stack: "private" } });
  assert.deepEqual(fields, { errorType: "Error", locations: [] });
});

for (const options of [{}, { fail: "database" }, { fail: "signature" }, { duplicate: true }, { invalidSignature: true }]) {
  test(`actual webhook logging excludes sensitive fields: ${JSON.stringify(options)}`, async () => {
    const run = harness(options);
    const response = await run.invoke(event);
    assert.equal(response.statusCode, options.invalidSignature ? 401 : options.fail ? 503 : 200);
    const emitted = JSON.stringify(run.logs);
    assert.doesNotMatch(emitted, /customer-private|card-private|brand-private|provider-secret|card_details|amount_money|customer_id/);
    assert.ok(run.logs.length > 0);
    if (!options.invalidSignature && !options.fail) assert.match(emitted, /event-123/);
  });
}

test("invalid JSON and invalid payload diagnostics never echo the body", async () => {
  for (const body of ['{"customer":"customer-private",broken', { customer: "customer-private" }]) {
    const run = harness();
    assert.equal((await run.invoke(body)).statusCode, 400);
    assert.doesNotMatch(JSON.stringify(run.logs), /customer-private/);
  }
});

test("receipt helper also sanitizes thrown provider errors and still rethrows", async () => {
  const logs = [];
  const safeLog = load("lib/squareWebhookLog.cjs", { "./logger.cjs": { error: (...args) => logs.push(args) } });
  const failure = new Error("customer-private@example.test provider-secret");
  const receipt = load("lib/sendReceiptEmail.cjs", {
    "./squareWebhookLog.cjs": safeLog,
    resend: { Resend: class { constructor() { this.emails = { send: async () => { throw failure; } }; } } },
  });
  await assert.rejects(receipt.sendReceiptEmail({ amountCents: 500, paymentId: "square-123" }), /provider-secret/);
  assert.match(JSON.stringify(logs), /square-123/);
  assert.doesNotMatch(JSON.stringify(logs), /customer-private|provider-secret/);
});


test("receipt helper treats a resolved provider rejection as failure", async () => {
  const logs = [];
  const safeLog = load("lib/squareWebhookLog.cjs", { "./logger.cjs": { error: (...args) => logs.push(args) } });
  const receipt = load("lib/sendReceiptEmail.cjs", {
    "./squareWebhookLog.cjs": safeLog,
    resend: { Resend: class { constructor() { this.emails = { send: async (_body, options) => {
      assert.equal(options.idempotencyKey, "receipt/test");
      return { data: null, error: { message: "private-email@example.test" } };
    } }; } } },
  });
  await assert.rejects(receipt.sendReceiptEmail({ amountCents: 500, paymentId: "square-123", idempotencyKey: "receipt/test" }), /did not confirm/);
  assert.doesNotMatch(JSON.stringify(logs), /private-email/);
});
