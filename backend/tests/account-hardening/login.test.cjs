const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createRequire } = require('node:module');
const bcrypt = require('bcrypt');
const passwords = require('../../lib/passwords.cjs');
function load(file, deps) {
  const full = path.resolve(__dirname, '../..', file), module = { exports: {} }, local = createRequire(full);
  vm.runInNewContext(fs.readFileSync(full, 'utf8'), { module, require: n => deps[n] || local(n), process, Buffer, Date, AbortSignal });
  return module.exports;
}
test('dummy bcrypt rounds match authoritative hashing cost and dummy work is valid', async () => {
  assert.equal(bcrypt.getRounds(passwords.DUMMY_PASSWORD_HASH), passwords.PASSWORD_ROUNDS);
  assert.equal(bcrypt.getRounds(await passwords.hashPassword('synthetic-cost1!')), passwords.PASSWORD_ROUNDS);
  assert.equal(await passwords.comparePassword('different-input1!', passwords.DUMMY_PASSWORD_HASH), false);
});
for (const kind of ['unknown', 'wrong', 'locked', 'inactive']) test(`${kind} performs exactly one bcrypt comparison`, async () => {
  const calls = [];
  const service = load('lib/loginAttempts.cjs', { './passwords.cjs': { ...passwords, comparePassword: async (...args) => {
    calls.push(args); return passwords.comparePassword(...args);
  } } });
  const user = kind === 'unknown' ? null : { id: 1, email: 'test@example.test', passwordHash: passwords.DUMMY_PASSWORD_HASH, isActive: kind !== 'inactive', failedLoginAttempts: 0, lockoutUntil: kind === 'locked' ? new Date(Date.now() + 900000) : null };
  const db = { user: { findUnique: async () => user }, $transaction: fn => fn({
    $queryRaw: async parts => parts.join('').includes('UTC_TIMESTAMP') ? [{ now: new Date() }] : [user],
    user: { update: async () => {} },
  }) };
  assert.equal(await service.authenticatePassword(db, 'test@example.test', 'wrong-input1!'), null);
  assert.equal(calls.length, 1); assert.equal(calls[0][1], passwords.DUMMY_PASSWORD_HASH);
});


test('Prisma error events never forward raw errors or query values into logs', () => {
  const events = {}, logs = [];
  load('lib/prisma.cjs', { '@prisma/client': { PrismaClient: class { $on(name, fn) { events[name] = fn; } } },
    './logger.cjs': { error: (...args) => logs.push(args), warn: (...args) => logs.push(args) } });
  events.error({ message: 'private passwordHash email@example.test', target: 'private query' });
  assert.equal(JSON.stringify(logs), JSON.stringify([['Database operation unavailable', { category: 'database_failure' }]]));
});

test('registration mail uses a bounded provider request and never sends a password or account state', async () => {
  let message, options;
  const sender = load('lib/sendRegistrationEmail.cjs', { resend: { Resend: class { emails = { send: async (body, settings) => { message = body; options = settings; return { data: { id: 'synthetic' } }; } }; } } });
  const original = AbortSignal.timeout, durations = [];
  AbortSignal.timeout = ms => { durations.push(ms); return original(ms); };
  try { await sender.sendRegistrationEmail('recipient@example.test', '123456'); }
  finally { AbortSignal.timeout = original; }
  assert.deepEqual(durations, [10000]); assert.ok(options.signal instanceof AbortSignal);
  assert.equal(message.to, 'recipient@example.test'); assert.match(message.text, /123456/);
  assert.match(message.text, /does not sign you in or change an existing account/);
  assert.equal(message.password, undefined); assert.equal(message.passwordHash, undefined);
});
