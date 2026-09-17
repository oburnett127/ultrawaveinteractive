const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createRequire } = require('node:module');
const { createHmac } = require('node:crypto');
const { browserOrigins, parseOrigin, makeBrowserSecurity } = require('../../lib/browserSecurity.cjs');
const canonical = 'https://ultrawaveinteractive.com';
const bad = ['http://localhost:3000', canonical + '.evil.example', 'https://hostile.example', 'null', 'not an origin', canonical + '/', canonical + '/path', 'https://user@ultrawaveinteractive.com', canonical + ' https://hostile.example'];
function load(file, deps, env) {
  const full = path.resolve(__dirname, '../..', file), module = { exports: {} }, local = createRequire(full);
  vm.runInNewContext(fs.readFileSync(full, 'utf8'), { module, exports: module.exports, require: n => Object.hasOwn(deps, n) ? deps[n] : local(n), process: { env }, Buffer, global, URL, AbortSignal });
  return module.exports;
}
async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  t.after(() => new Promise(r => server.close(r)));
  return `http://127.0.0.1:${server.address().port}`;
}
test('configuration chooses exactly one validated origin; serialized header parser rejects garbage', () => {
  for (const host of [canonical, 'https://www.ultrawaveinteractive.com']) assert.deepEqual(browserOrigins({ NODE_ENV: 'production', FRONTEND_URL: host }), [host]);
  assert.deepEqual(browserOrigins({ NODE_ENV: 'development' }), ['http://localhost:3000']);
  assert.deepEqual(browserOrigins({ NODE_ENV: 'test', FRONTEND_URL: 'http://localhost:3001' }), ['http://localhost:3001']);
  for (const value of [...bad, undefined, '*', 'https://ultrawaveinteractive.com?x', 'https://ultrawaveinteractive.com#x']) {
    if (value !== canonical + '/') assert.throws(() => browserOrigins({ NODE_ENV: 'production', FRONTEND_URL: value }));
  }
  for (const value of bad.slice(3)) assert.equal(parseOrigin(value), null);
});
test('production app HTTP wiring: CORS, all unsafe families, exemptions, raw signed Square callback', async t => {
  const env = { NODE_ENV: 'production', FRONTEND_URL: canonical, SQUARE_WEBHOOK_SIGNATURE_KEY: 'synthetic-square-key' };
  const effects = [], revoked = [], events = [];
  const noop = (_req, _res, next) => next();
  const deps = {
    './lib/browserSecurity.cjs': { makeBrowserSecurity: () => makeBrowserSecurity(env) },
    './middleware/slowRequestLogger.cjs': noop,
    './lib/operations.cjs': { state: {}, makeReadiness: () => async () => ({ status: 'ready' }) },
    './lib/redis.cjs': { getRedis: async () => ({ isReady: true }) },
    './middleware/securityRateLimit.cjs': { makeRateLimit: () => noop },
    './lib/cloudflareNormalize.cjs': () => {}, './lib/csp.cjs': () => {},
    '../lib/redis.cjs': { getRedis: async () => ({ del: async key => revoked.push(key) }) },
    '../lib/authSession.cjs': { deleteAuthSession: async token => revoked.push(token) },
    '../lib/paymentRuntime.cjs': { service: { acceptEvent: async event => { events.push(event); return {}; } } },
  };
  deps['./routes/authLogout.route.cjs'] = load('routes/authLogout.route.cjs', deps, env);
  deps['./routes/squareWebhook.route.cjs'] = load('routes/squareWebhook.route.cjs', deps, env);
  // Keep actual Express mount graph; boundary sentinels prove rejected requests
  // never enter mutation handlers. Real datastore ceremonies run in account suites.
  const source = fs.readFileSync(path.resolve(__dirname, '../../app.cjs'), 'utf8');
  for (const [, name] of source.matchAll(/require\("(\.\/routes\/[^"\n]+)"\)/g)) {
    if (deps[name]) continue;
    const router = express.Router();
    router.use((req, res) => { effects.push(req.originalUrl); res.json({ ok: true }); });
    deps[name] = router;
  }
  const base = await listen(t, load('app.cjs', deps, env));
  const send = (url, method = 'POST', headers = {}, body = '{}') => fetch(base + url, { method, headers: { 'content-type': 'application/json', ...headers }, body: ['GET','HEAD','OPTIONS'].includes(method) ? undefined : body });
  const mutations = [['POST','/api/auth/logout'], ['POST','/api/auth/login'], ['POST','/api/auth/verify-otp'], ['POST','/api/register'], ['POST','/api/register/verify'], ['POST','/api/otp/init'], ['POST','/api/otp/send'], ['POST','/api/otp/resend'], ['POST','/api/auth/forgot-password'], ['POST','/api/auth/reset-password'], ['POST','/api/change-password'], ['POST','/api/blog/create'], ['PUT','/api/blog/123'], ['DELETE','/api/blog/123'], ['POST','/api/payment'], ['POST','/api/payment/attempts'], ['POST','/api/payment/attempts/123/submit'], ['POST','/api/payment/attempts/123/cancel'], ['POST','/api/payment/review/123']];
  for (const [method, url] of mutations) await t.test(`${method} ${url}: hostile/missing origins cannot mutate`, async () => {
    for (const origin of [...bad, undefined]) {
      const before = [effects.length, revoked.length];
      const res = await send(url, method, { ...(origin === undefined ? {} : { Origin: origin }), Cookie: 'token=victim; otp_session=pending; registration_session=proof' });
      assert.equal(res.status, 403); assert.equal((await res.json()).code, 'CSRF_ORIGIN_REJECTED');
      assert.equal(res.headers.get('access-control-allow-origin'), null); assert.equal(res.headers.get('access-control-allow-credentials'), null);
      assert.match(res.headers.get('cache-control'), /private, no-store/); assert.match(res.headers.get('vary'), /Origin/);
      assert.deepEqual([effects.length, revoked.length], before);
    }
    for (const site of [undefined, 'same-origin', 'same-site']) assert.equal((await send(url, method, { Origin: canonical, ...(site ? { 'Sec-Fetch-Site': site } : {}) })).status, 200);
    for (const site of ['cross-site','none','garbage']) assert.equal((await send(url, method, { Origin: canonical, 'Sec-Fetch-Site': site })).status, 403);
  });
  await t.test('form logout rejected before cookie clearing or revocation', async () => {
    const before = revoked.length;
    const res = await send('/api/auth/logout', 'POST', { Origin: 'https://hostile.example', 'content-type': 'application/x-www-form-urlencoded', Cookie: 'token=victim' }, 'x=1');
    assert.equal(res.status, 403); assert.deepEqual(res.headers.getSetCookie(), []); assert.equal(revoked.length, before);
  });
  await t.test('preflight is side effect free, bounded and varies even on denial', async () => {
    const before = [effects.length, revoked.length];
    const good = await send('/api/auth/logout', 'OPTIONS', { Origin: canonical, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' });
    assert.equal(good.status, 204); assert.equal(good.headers.get('access-control-allow-origin'), canonical); assert.equal(good.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(good.headers.get('access-control-allow-methods'), 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS');
    assert.equal(good.headers.get('access-control-allow-headers'), 'Content-Type,X-Salesbot-Session,X-Salesbot-Token');
    // Denied OPTIONS must stop before downstream route middleware too.
    for (const origin of bad) {
      const res = await send('/api/auth/logout', 'OPTIONS', { Origin: origin, 'Access-Control-Request-Method': 'POST' });
      assert.equal(res.headers.get('access-control-allow-origin'), null); assert.match(res.headers.get('vary'), /Origin/);
    }
    assert.deepEqual([effects.length, revoked.length], before);
  });
  await t.test('CORS denial is not request authorization: public direct HTTP passes, cookie mutation fails', async () => {
    for (const url of ['/api/contact','/api/salesbot','/api/salesbot/init','/api/salesbot/challenge','/api/leads']) {
      const res = await send(url, 'POST', { Origin: 'https://hostile.example' }); assert.equal(res.status, 200); assert.equal(res.headers.get('access-control-allow-origin'), null);
    }
    for (const url of ['/health','/ready']) assert.equal((await send(url, 'GET')).status, 200);
  });
  await t.test('Square SDK authenticates exact raw bytes without browser headers', async () => {
    const body = '{ "type": "synthetic", "event_id": "synthetic-event" }';
    const signature = createHmac('sha256', env.SQUARE_WEBHOOK_SIGNATURE_KEY).update(canonical + '/api/webhooks/square' + body).digest('base64');
    assert.equal((await send('/api/webhooks/square', 'POST', { 'x-square-hmacsha256-signature': signature }, body)).status, 200); assert.equal(events.length, 1);
    assert.equal((await send('/api/webhooks/square', 'POST', { 'x-square-hmacsha256-signature': 'invalid' }, body)).status, 401); assert.equal(events.length, 1);
  });
});
test('development localhost and explicitly configured www each use the same CORS/CSRF rule', async t => {
  for (const env of [{ NODE_ENV: 'test' }, { NODE_ENV: 'production', FRONTEND_URL: 'https://www.ultrawaveinteractive.com' }]) {
    const policy = makeBrowserSecurity(env), app = express(); app.use(policy.cors, policy.csrf); app.post('/', (_req,res) => res.sendStatus(200));
    const base = await listen(t, app), origin = browserOrigins(env)[0];
    const res = await fetch(base, { method: 'POST', headers: { Origin: origin } }); assert.equal(res.status, 200); assert.equal(res.headers.get('access-control-allow-origin'), origin);
    assert.equal((await fetch(base, { method: 'POST', headers: { Origin: canonical } })).status, 403);
  }
});
test('all authority setters and clearers serialize production host-only Lax cookies over HTTP', async t => {
  const cookies = load('lib/authCookies.cjs', {}, { NODE_ENV: 'production' });
  const app = express();
  app.post('/issue', (_req,res) => { cookies.setAuthCookie(res,'synthetic'); cookies.setPreAuthCookie(res,'synthetic'); cookies.setRegistrationCookie(res,'synthetic'); res.end(); });
  app.post('/clear', (_req,res) => { cookies.clearAuthCookie(res); cookies.clearPreAuthCookie(res); cookies.clearRegistrationCookie(res); res.end(); });
  const base = await listen(t,app);
  for (const action of ['issue','clear']) {
    const res = await fetch(base+'/'+action,{method:'POST'}), values = res.headers.getSetCookie();
    assert.equal(values.length,3);
    for (const [i,name] of ['token','otp_session','registration_session'].entries()) {
      assert.ok(values[i].startsWith(name+'=')); assert.match(values[i],/; HttpOnly/); assert.match(values[i],/; Secure/);
      assert.match(values[i],/; SameSite=Lax/); assert.match(values[i],/; Path=\/(?:;|$)/); assert.doesNotMatch(values[i],/; Domain=/i);
      if(action==='issue') assert.match(values[i],new RegExp('Max-Age='+[604800,600,300][i]+';'));
    }
  }
});
test('production lead token endpoint is independent of cookies and missing Origin', async t => {
  const env={NODE_ENV:'production',FRONTEND_URL:canonical,LEADS_API_TOKEN:'synthetic-leads-key'};
  const app=express(), policy=makeBrowserSecurity(env);
  app.use(policy.cors,policy.csrf,express.json());
  app.use('/api/leads',load('routes/leads.route.cjs',{'../lib/capturePrisma.cjs':{}},env));
  const base=await listen(t,app);
  const post=headers=>fetch(base+'/api/leads',{method:'POST',headers:{'content-type':'application/json',...headers},body:'{}'});
  assert.equal((await post({Cookie:'token=victim'})).status,403);
  assert.equal((await post({'X-Leads-Api-Key':'wrong'})).status,403);
  const acceptedAuth=await post({'X-Leads-Api-Key':env.LEADS_API_TOKEN});
  assert.equal(acceptedAuth.status,400); // Valid header reaches normal input validation.
  assert.equal(acceptedAuth.headers.get('access-control-allow-origin'),null);
});
