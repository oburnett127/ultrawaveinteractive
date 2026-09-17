const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const { createRequire } = require('node:module');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { createClient } = require('redis');
const express = require('express');
const bcrypt = require('bcrypt');
const cookieParser = require('cookie-parser');
const { issueRegistration, completeRegistration } = require('../../lib/pendingRegistration.cjs');
const { completeAttempt, authenticatePassword } = require('../../lib/loginAttempts.cjs');
const { makeRateLimit } = require('../../middleware/securityRateLimit.cjs');
const { makeAccountIngress } = require('../../middleware/accountIngress.cjs');
const { PASSWORD_ROUNDS } = require('../../lib/passwords.cjs');
const gate = () => { let release; const promise = new Promise(r => { release = r; }); return { promise, release }; };
const ip = () => '2001:db8:' + randomBytes(12).toString('hex').match(/.{4}/g).join(':');
const address = () => randomUUID() + '@example.test';
function load(file, deps) {
  const full = path.resolve(__dirname, '../..', file), module = { exports: {} }, local = createRequire(full);
  vm.runInNewContext(fs.readFileSync(full, 'utf8'), { module, require: n => deps[n] || local(n), process, Buffer, Date, AbortSignal });
  return module.exports;
}
const url = process.env.ACCOUNT_TEST_DATABASE_URL, socket = process.env.SECURITY_TEST_REDIS_SOCKET;
if (!url || !socket) test('account hardening requires disposable real MySQL and Redis', { skip: true }, () => {});
else test('M11 real MySQL transitions, HTTP enumeration and Redis abuse boundaries', { timeout: 120000 }, async t => {
  assert.equal(new URL(url).pathname, '/account_security_test');
  assert.equal(new URL(url).searchParams.get('socket'), '/tmp/commit4-mysql/mysql.sock');
  assert.equal(socket, '/tmp/commit3-security/redis.sock');
  const db = new PrismaClient({ datasourceUrl: url, log: [] });
  const redis = createClient({ socket: { path: socket, reconnectStrategy: false }, disableOfflineQueue: true });
  redis.on('error', () => {}); await redis.connect();
  t.after(async () => { await db.$disconnect(); await redis.close(); });
  const hash = await bcrypt.hash('synthetic-password1!', PASSWORD_ROUNDS);
  const fresh = data => db.user.create({ data: { email: address(), passwordHash: hash, ...data } });
  const row = u => db.user.findUnique({ where: { id: u.id } });
  await t.test('first/below threshold/threshold failures count exactly with a 15-minute internal window', async () => {
    const u = await fresh();
    for (let i = 1; i <= 5; i++) {
      assert.equal(await completeAttempt(db, u, false), null);
      const state = await row(u); assert.equal(state.failedLoginAttempts, i);
      if (i < 5) assert.equal(state.lockoutUntil, null);
      else assert.ok(Math.abs(state.lockoutUntil.getTime() - Date.now() - 900000) < 5000);
    }
    const locked = await row(u);
    await completeAttempt(db, u, false);
    const after = await row(u); assert.equal(after.failedLoginAttempts, 6); assert.deepEqual(after.lockoutUntil, locked.lockoutUntil);
    assert.ok(await completeAttempt(db, u, true)); assert.equal((await row(u)).failedLoginAttempts, 0); assert.equal((await row(u)).lockoutUntil, null);
  });
  await t.test('20 simultaneous failures count exactly; wrong attempts fail and correct password clears state', async () => {
    const u = await fresh();
    const results = await Promise.all(Array.from({ length: 20 }, () => completeAttempt(db, u, false)));
    assert.ok(results.every(r => r === null)); const state = await row(u);
    assert.equal(state.failedLoginAttempts, 20); assert.ok(state.lockoutUntil > new Date());
    assert.ok(await authenticatePassword(db, u.email, 'synthetic-password1!'));
    assert.equal((await row(u)).failedLoginAttempts, 0);
  });
  await t.test('expired lock starts a new failure cycle; valid login resets expired/below-threshold state', async () => {
    const u = await fresh({ failedLoginAttempts: 7, lockoutUntil: new Date(0) });
    await completeAttempt(db, u, false); assert.equal((await row(u)).failedLoginAttempts, 1); assert.equal((await row(u)).lockoutUntil, null);
    assert.ok(await completeAttempt(db, u, true)); assert.equal((await row(u)).failedLoginAttempts, 0);
    await db.user.update({ where: { id: u.id }, data: { failedLoginAttempts: 5, lockoutUntil: new Date(0) } });
    assert.ok(await completeAttempt(db, u, true)); assert.equal((await row(u)).lockoutUntil, null);
  });
  async function orderedRace(firstMatches, initial, expectedCount, successAllowed) {
    const u = await fresh({ failedLoginAttempts: initial }), entered = gate(), release = gate();
    const paused = { $transaction: (fn, options) => db.$transaction(tx => fn({ ...tx,
      $queryRaw: async (...args) => { const result = await tx.$queryRaw(...args); if (args[0].join('').includes('FOR UPDATE')) { entered.release(); await release.promise; } return result; },
    }), options) };
    const first = completeAttempt(paused, u, firstMatches); await entered.promise;
    const second = completeAttempt(db, u, !firstMatches); release.release();
    const results = await Promise.all([first, second]);
    assert.equal(Boolean(results[firstMatches ? 0 : 1]), successAllowed);
    assert.equal((await row(u)).failedLoginAttempts, expectedCount);
  }
  await t.test('threshold failure first: racing correct current password resets failure state', () => orderedRace(false, 4, 0, true));
  await t.test('success first: following failure starts at one, without lost update', () => orderedRace(true, 4, 1, true));
  await t.test('failure below threshold first: current legitimate success resets it', () => orderedRace(false, 2, 0, true));
  for (const matches of [true, false]) await t.test(`password replacement while comparison in flight discards stale ${matches ? 'success' : 'failure'}`, async () => {
    const u = await fresh({ failedLoginAttempts: 3 }), compared = gate(), release = gate();
    const service = load('lib/loginAttempts.cjs', { './passwords.cjs': { DUMMY_PASSWORD_HASH: hash, comparePassword: async () => { compared.release(); await release.promise; return matches; } } });
    const pending = service.authenticatePassword(db, u.email, 'synthetic-input1!'); await compared.promise;
    await db.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash('new-synthetic-password2!', 12), failedLoginAttempts: 0, lockoutUntil: null } });
    release.release(); assert.equal(await pending, null); assert.equal((await row(u)).failedLoginAttempts, 0); assert.equal((await row(u)).lockoutUntil, null);
  });
  for (const state of ['inactive', 'deleted', 'renamed']) await t.test(`current ${state} account invalidates previously checked credentials`, async () => {
    const u = await fresh();
    if (state === 'deleted') await db.user.delete({ where: { id: u.id } });
    else await db.user.update({ where: { id: u.id }, data: state === 'inactive' ? { isActive: false } : { email: address() } });
    assert.equal(await completeAttempt(db, u, true), null);
  });
  let outage = false, dbOutage = false, transactionOutage = false, mail = 0, registrationDelivery = true;
  const registrationMail = [];
  const logs = [];
  const provider = async () => { if (outage) throw Error('private Redis detail'); return redis; };
  const prisma = new Proxy(db, { get(target, property) {
    if (property === '$transaction' && transactionOutage) return async () => { throw Error('private transaction detail'); };
    if (property === 'user' && dbOutage) return { findUnique: async () => { throw Error('private MySQL detail'); }, create: async () => { throw Error('private MySQL detail'); } };
    const value = target[property]; return typeof value === 'function' ? value.bind(target) : value;
  } });
  const deps = { '../lib/sendRegistrationEmail.cjs': { sendRegistrationEmail: async (email, code) => { registrationMail.push({ email, code }); return registrationDelivery ? { data: { id: 'synthetic' } } : { error: { message: 'private delivery detail' } }; } }, '../lib/prisma.cjs': prisma, '../lib/redis.cjs': { getRedis: provider },
    '../lib/verifyRecaptchaToken.cjs': async () => ({ success: true }),
    '../lib/logger.cjs': { error: (...args) => logs.push(args), warn: (...args) => logs.push(args), info: () => {} },
    resend: { Resend: class { emails = { send: async () => { mail++; return { data: { id: 'synthetic' } }; } }; } },
  };
  const app = express(); app.set('trust proxy', 1); app.use(cookieParser());
  const limiter = (name, scope) => makeRateLimit({ name, scope, limit: name === 'registrationVerify' ? 10 : 5, windowSeconds: name === 'register' ? 3600 : 300, redisProvider: provider });
  app.use(makeAccountIngress(name => limiter(name, 'ip'))); app.use(require('../../lib/browserSecurity.cjs').makeBrowserSecurity({NODE_ENV:'test'}).csrf); app.use(express.json());
  app.use('/api/auth/login', limiter('login', 'account'), load('routes/authLogin.route.cjs', deps));
  app.use('/api/register/verify', limiter('registrationVerify', 'account'), load('routes/registerVerify.route.cjs', deps));
  app.use('/api/register', limiter('register', 'account'), load('routes/register.route.cjs', deps));
  app.use('/api/auth', load('routes/forgotPassword.route.cjs', deps));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); t.after(() => new Promise(r => server.close(r)));
  async function post(endpoint, body, client = ip(), headers = {}) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${endpoint}`, { method: 'POST', headers: { Origin: 'http://localhost:3000', 'content-type': 'application/json', 'x-forwarded-for': client, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control'), cookies: res.headers.getSetCookie() };
  }
  const login = (email, password = 'wrong-password1!', client, headers) => post('/api/auth/login', { email, password, recaptchaToken: 'synthetic' }, client, headers);
  await t.test('unknown, wrong, threshold, over-threshold wrong password and inactive HTTP failures are identical and issue no cookies', async () => {
    const known = await fresh(), locked = await fresh({ failedLoginAttempts: 5, lockoutUntil: new Date(Date.now() + 900000) }), inactive = await fresh({ isActive: false }), threshold = await fresh({ failedLoginAttempts: 4 });
    const responses = await Promise.all([login(address()), login(known.email), login(locked.email), login(inactive.email), login(threshold.email)]);
    for (const result of responses) assert.deepEqual(result, { status: 401, body: { message: 'Invalid email or password.' }, cache: 'private, no-store', cookies: [] });
  });
  await t.test('valid current credential issues only OTP authority, never authenticated session', async () => {
    const u = await fresh(); const r = await login(u.email, 'synthetic-password1!');
    assert.equal(r.status, 200); assert.equal(r.body.requiresOtp, true); assert.equal(r.cookies.length, 1); assert.match(r.cookies[0], /^otp_session=/);
  });
  await t.test('rotating emails hits IP bucket; all nonexistent attempts are accounted', async () => {
    const client = ip(); for (let i = 0; i < 5; i++) assert.equal((await login(address(), undefined, client)).status, 401);
    assert.equal((await login(address(), undefined, client)).status, 429);
  });
  for (const exists of [false, true]) await t.test(`rotating IPs hits normalized account bucket, existence=${exists}`, async () => {
    const email = exists ? (await fresh()).email : address();
    for (let i = 0; i < 5; i++) assert.equal((await login(i % 2 ? ` ${email.toUpperCase()} ` : email)).status, 401);
    assert.equal((await login(email)).status, 429);
    const key = 'rl:v2:login:account:' + createHash('sha256').update(email).digest('hex');
    assert.equal(await redis.zCard(key), 5); assert.ok(await redis.ttl(key) <= 300); assert.equal(key.length, 84);
  });
  await t.test('20-request concurrent burst cannot exceed five IP admissions, spoofed CF header irrelevant', async () => {
    const client = ip(); const results = await Promise.all(Array.from({ length: 20 }, (_, i) => login(address(), undefined, client, { 'cf-connecting-ip': `192.0.2.${i+1}` })));
    assert.equal(results.filter(r => r.status === 401).length, 5); assert.equal(results.filter(r => r.status === 429).length, 15);
  });
  for (const endpoint of ['/api/auth/login', '/api/register']) await t.test(`${endpoint} malformed JSON/types cannot bypass total IP capacity`, async () => {
    const client = ip();
    for (const body of ['{', { email: [] }, { email: {} }, { email: null }, { email: true }]) assert.equal((await post(endpoint, body, client)).status, 400);
    assert.equal((await post(endpoint, '{', client)).status, 429);
  });
  await t.test('Redis outage fails closed for both entrypoints without authority', async () => {
    outage = true;
    try { for (const endpoint of ['/api/auth/login', '/api/register', '/api/register/verify']) { const r = await post(endpoint, {}); assert.equal(r.status, 503); assert.deepEqual(r.cookies, []); assert.doesNotMatch(JSON.stringify(r), /private Redis/); } } finally { outage = false; }
  });
  await t.test('MySQL failure is bounded operational failure, not credentials or success', async () => {
    dbOutage = true;
    try { const r = await login(address()); assert.equal(r.status, 503); assert.deepEqual(r.cookies, []); assert.doesNotMatch(JSON.stringify(r), /private MySQL/); } finally { dbOutage = false; }
  });
  await t.test('MySQL transition failure cannot issue OTP authority or reset counts', async () => {
    const u = await fresh({ failedLoginAttempts: 2 }); transactionOutage = true;
    try { const r = await login(u.email, 'synthetic-password1!'); assert.equal(r.status, 503); assert.deepEqual(r.cookies, []); assert.doesNotMatch(JSON.stringify(r), /private transaction/); }
    finally { transactionOutage = false; }
    assert.equal((await row(u)).failedLoginAttempts, 2);
  });
  await t.test('rollback after attempt update leaves authoritative state unchanged', async () => {
    const u = await fresh({ failedLoginAttempts: 2 });
    const rollback = { $transaction: (fn, options) => db.$transaction(async tx => { await fn(tx); throw Error('synthetic rollback'); }, options) };
    await assert.rejects(completeAttempt(rollback, u, true), /synthetic rollback/);
    assert.equal((await row(u)).failedLoginAttempts, 2);
  });
  await t.test('account-only concurrent burst admits at most five across distinct IPs', async () => {
    const email = address();
    const results = await Promise.all(Array.from({ length: 20 }, () => login(email)));
    assert.equal(results.filter(r => r.status === 401).length, 5); assert.equal(results.filter(r => r.status === 429).length, 15);
  });
  await t.test('strict malformed email inputs fail before MySQL and never create account keys', async () => {
    dbOutage = true;
    try {
      for (const email of [[], {}, true, null, 'x'.repeat(255), 'not-email']) {
        const r = await login(email); assert.equal(r.status, 400); assert.deepEqual(r.cookies, []);
      }
    } finally { dbOutage = false; }
  });
  const register = (emailText, password = 'synthetic-registration1!') => post('/api/register', { emailText, name: 'Submitted', password, recaptchaToken: 'synthetic' });
  const pendingCookie = r => r.cookies.find(c => c.startsWith('registration_session=')).split(';')[0];
  const publicRegistration = r => ({ ...r, cookies: r.cookies.map(c => c.replace(/registration_session=[a-f0-9]{64}/, 'registration_session=<opaque>').replace(/Expires=[^;]+/i, 'Expires=<expiry>')) });
  const verifyRegistration = (emailText, issued, code) => post('/api/register/verify', { emailText, code, recaptchaToken: 'synthetic' }, ip(), { Cookie: pendingCookie(issued) });
  await t.test('attacker threshold cannot veto correct password once distributed capacity is available', async () => {
    const u = await fresh();
    for (let i = 0; i < 5; i++) assert.equal((await login(u.email)).status, 401);
    assert.ok((await row(u)).lockoutUntil > new Date());
    assert.equal((await login(u.email, 'synthetic-password1!')).status, 429);
    // Expire only this disposable account bucket to model capacity returning.
    const bucket = 'rl:v2:login:account:' + createHash('sha256').update(u.email).digest('hex');
    await redis.pExpire(bucket, -1);
    const result = await login(u.email, 'synthetic-password1!');
    assert.equal(result.status, 200); assert.equal(result.body.requiresOtp, true);
    assert.equal(result.cookies.length, 1); assert.match(result.cookies[0], /^otp_session=/);
    assert.equal((await row(u)).failedLoginAttempts, 0); assert.equal((await row(u)).lockoutUntil, null);
  });
  await t.test('register then login before mailbox proof is identical for unused/existing email', async () => {
    const u = await fresh({ name: 'Original' }), before = await row(u), unused = address();
    const a = await register(unused), b = await register(` ${u.email.toUpperCase()} `);
    assert.deepEqual(publicRegistration(a), publicRegistration(b)); assert.equal(a.status, 202);
    assert.equal(a.cookies.length, 1); assert.match(a.cookies[0], /HttpOnly/);
    assert.deepEqual(a.body, { ok: true, message: 'Request accepted. If email delivery succeeds, enter the registration code sent to this address. No account is created until verification.' });
    assert.equal(await db.user.count({ where: { email: unused } }), 0); assert.deepEqual(await row(u), before);
    const attempts = await Promise.all([login(unused, 'synthetic-registration1!'), login(u.email, 'synthetic-registration1!')]);
    assert.deepEqual(attempts[0], attempts[1]); assert.equal(attempts[0].status, 401); assert.deepEqual(attempts[0].cookies, []);
    const delivered = registrationMail.filter(m => [unused, u.email].includes(m.email)); assert.equal(delivered.length, 2);
    const completed = await Promise.all([verifyRegistration(unused, a, delivered.find(m => m.email === unused).code), verifyRegistration(u.email, b, delivered.find(m => m.email === u.email).code)]);
    assert.deepEqual(completed[0], completed[1]); assert.equal(completed[0].status, 200);
    assert.ok(completed[0].cookies.every(c => c.startsWith('registration_session=;')));
    assert.equal(await db.user.count({ where: { email: unused } }), 1);
    assert.equal(await bcrypt.compare('synthetic-registration1!', (await db.user.findUnique({ where: { email: unused } })).passwordHash), true);
    assert.equal((await row(u)).passwordHash, before.passwordHash); assert.equal((await row(u)).name, before.name);
    assert.equal((await login(unused, 'synthetic-registration1!')).body.requiresOtp, true);
    assert.equal((await login(u.email, 'synthetic-registration1!')).status, 401);
  });
  await t.test('provider rejection has the same pending browser contract and creates no premature user', async () => {
    const a = await register(address()); registrationDelivery = false;
    let b; try { b = await register(address()); } finally { registrationDelivery = true; }
    assert.deepEqual(publicRegistration(a), publicRegistration(b)); assert.doesNotMatch(JSON.stringify(b), /private delivery/);
  });
  await t.test('registration initiation makes no MySQL lookup/write; completion outage consumes authority safely', async () => {
    const email = address(); dbOutage = true;
    let issued;
    try {
      issued = await register(email); assert.equal(issued.status, 202);
      const r = await verifyRegistration(email, issued, registrationMail.at(-1).code);
      assert.equal(r.status, 503); assert.deepEqual(r.cookies, []); assert.doesNotMatch(JSON.stringify(r), /private MySQL/);
    } finally { dbOutage = false; }
    assert.equal((await verifyRegistration(email, issued, registrationMail.at(-1).code)).status, 400);
    assert.equal(await db.user.count({ where: { email } }), 0);
  });
  await t.test('five concurrent pending registrations create zero users until proof, then exactly one user', async () => {
    const email = address();
    const issued = await Promise.all(Array.from({ length: 5 }, () => register(email)));
    for (const r of issued) { assert.equal(r.status, 202); assert.deepEqual(publicRegistration(r), publicRegistration(issued[0])); }
    assert.equal(await db.user.count({ where: { email } }), 0);
    const delivered = registrationMail.filter(m => m.email === email);
    // Match each opaque cookie to its authoritative payload/code, independent of response order.
    const completions = await Promise.all(issued.map(async r => {
      const id = pendingCookie(r).split('=')[1], key = 'registration:v1:' + createHash('sha256').update(id).digest('hex');
      const fields = JSON.parse(JSON.parse(await redis.get(key)).payload);
      const code = (await Promise.all(delivered.map(async m => await bcrypt.compare(m.code, fields.codeHash) ? m.code : null))).find(Boolean);
      return verifyRegistration(email, r, code);
    }));
    for (const r of completions) { assert.equal(r.status, 200); assert.deepEqual(r, completions[0]); }
    assert.equal(await db.user.count({ where: { email } }), 1);
  });
  await t.test('16 concurrent completions of one mailbox proof have exactly one consumer/user creation', async () => {
    const email = address(), pending = await issueRegistration(redis, { email, name: null, passwordHash: hash });
    let creates = 0;
    const counted = { user: { create: args => { creates++; return db.user.create(args); } } };
    const results = await Promise.allSettled(Array.from({ length: 16 }, () => completeRegistration(redis, counted, pending.id, pending.code, email)));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1); assert.equal(creates, 1);
    assert.equal(await db.user.count({ where: { email } }), 1);
  });
  await t.test('verification retains independent canonical IP and normalized-account limits', async () => {
    const client = ip();
    for (let i = 0; i < 10; i++) assert.equal((await post('/api/register/verify', '{', client)).status, 400);
    assert.equal((await post('/api/register/verify', '{', client)).status, 429);
    const email = address();
    for (let i = 0; i < 10; i++) assert.equal((await post('/api/register/verify', { emailText: i % 2 ? ` ${email.toUpperCase()} ` : email, code: '123456', recaptchaToken: 'synthetic' })).status, 400);
    assert.equal((await post('/api/register/verify', { emailText: email, code: '123456', recaptchaToken: 'synthetic' })).status, 429);
  });
  await t.test('mailbox verification cannot reactivate or modify an inactive existing account', async () => {
    const u = await fresh({ isActive: false }), before = await row(u), issued = await register(u.email);
    assert.equal((await verifyRegistration(u.email, issued, registrationMail.at(-1).code)).status, 200);
    assert.deepEqual(await row(u), before);
    assert.equal((await login(u.email, 'synthetic-registration1!')).status, 401);
  });
  await t.test('known/unknown recovery contract remains identical; unknown receives no reset email', async () => {
    const u = await fresh(), before = mail;
    const known = await post('/api/auth/forgot-password', { email: u.email, recaptchaToken: 'synthetic' }); assert.equal(mail, before + 1);
    const unknown = await post('/api/auth/forgot-password', { email: address(), recaptchaToken: 'synthetic' }); assert.equal(mail, before + 1);
    assert.equal(known.status, 200); assert.deepEqual(known, unknown);
  });
  assert.doesNotMatch(JSON.stringify(logs), /passwordHash|lockoutUntil|failedLoginAttempts|@example|private MySQL|private Redis/);
});
