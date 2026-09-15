const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHmac } = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// These names are intentional historical assertions, never module imports.
const retired = ['backend/verifySignature.js', 'backend/lib/squareWebhookHandler.js',
  'backend/lib/redisClient.cjs', 'backend/lib/redisManager.cjs'];
test('retired alternatives are absent and have no remaining repository references outside this regression inventory', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const obsolete of retired) {
    assert.equal(fs.existsSync(path.join(root, obsolete)), false, obsolete);
    const name = path.basename(obsolete, path.extname(obsolete));
    for (const file of files) {
      if (path.resolve(root, file) === __filename || !fs.existsSync(path.join(root, file))) continue;
      // Detect module paths, including extensionless and string-based references.
      const content = read(file);
      assert.equal(new RegExp(`(?:[/"'])${name}(?:\\.(?:cjs|js))?["'\\x60\\s]`).test(content), false, `${obsolete}: ${file}`);
    }
  }
});

test('canonical Redis, distributed limiter and byte-aware password policy remain wired into active flows', () => {
  for (const file of ['backend/app.cjs', 'backend/server.cjs', 'backend/middleware/securityRateLimit.cjs']) {
    assert.match(read(file), /require\(['"].*\/lib\/redis\.cjs['"]\)/);
  }
  assert.match(read('backend/app.cjs'), /require\(['"]\.\/middleware\/securityRateLimit\.cjs['"]\)/);
  for (const file of ['securityRateLimit', 'aiCostLimiter']) assert.match(read(`backend/middleware/${file}.cjs`), /require\(['"]\.\.\/lib\/slidingLimiter\.cjs['"]\)/);
  for (const file of ['register', 'authLogin', 'changePassword', 'resetPassword']) assert.match(read(`backend/routes/${file}.route.cjs`), /require\(['"]\.\.\/lib\/passwordPolicy\.cjs['"]\)/);
  assert.match(read('backend/lib/passwords.cjs'), /require\(['"]\.\/passwordPolicy\.cjs['"]\)/);
});

test('actual app mounts Square exactly once before JSON parsing and verifies the untouched raw body', async t => {
  Object.assign(process.env, require('../helpers/production-config.cjs')());
  const replace = (file, exports) => {
    const id = require.resolve(file), prior = require.cache[id];
    require.cache[id] = { id, filename: id, loaded: true, exports };
    t.after(() => { if (prior) require.cache[id] = prior; else delete require.cache[id]; });
  };
  let accepts = 0, redisCalls = 0;
  replace('../../lib/paymentRuntime.cjs', { service: { acceptEvent: async () => { accepts++; return { accepted: true }; } } });
  replace('../../lib/prisma.cjs', {});
  replace('../../lib/redis.cjs', { getRedis: async () => { redisCalls++; throw Error('unavailable'); } });
  const app = require('../../app.cjs');
  const router = require('../../routes/squareWebhook.route.cjs');
  const stack = app.router.stack;
  const mounts = stack.filter(layer => layer.handle === router);
  assert.equal(mounts.length, 1);
  const index = stack.indexOf(mounts[0]);
  assert.equal(stack[index - 1].name, 'rawParser');
  assert.ok(stack.findIndex(layer => layer.name === 'jsonParser') > index);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/webhooks/square`;
  const body = '{ "event_id": "synthetic-event",\n "type": "payment.updated" }';
  const signature = raw => createHmac('sha256', process.env.SQUARE_WEBHOOK_SIGNATURE_KEY)
    .update('https://ultrawaveinteractive.com/api/webhooks/square' + raw).digest('base64');
  const send = (raw, header, type = 'application/json') => fetch(base, { method: 'POST', headers: { 'content-type': type, 'x-square-hmacsha256-signature': header }, body: raw });
  assert.equal((await send(body, signature(body))).status, 200);
  assert.equal(accepts, 1);
  assert.equal((await send(body, signature(JSON.stringify(JSON.parse(body))))).status, 401);
  assert.equal((await send(body, 'invalid')).status, 401);
  assert.equal((await send(body, signature(body), 'text/plain')).status, 400);
  assert.equal((await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json', 'x-square-hmacsha256': signature(body) }, body })).status, 401);
  assert.equal(accepts, 1);
  assert.equal(redisCalls, 0, 'webhook must precede the general API Redis gate');
});
