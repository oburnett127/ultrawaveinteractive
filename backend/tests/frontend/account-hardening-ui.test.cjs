const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {url:'https://example.test/verifyotp'});
global.window = dom.window; global.document = dom.window.document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const {act} = React;
const {createRoot} = require('react-dom/client');
const swc = require(require.resolve('next/dist/build/swc', { paths: [path.resolve(__dirname, '../../../frontend')] }));
const frontend = path.resolve(__dirname,'../../../frontend');
const response = (body,status=200) => ({ok:status>=200&&status<300,status,json:async()=>body,headers:new Headers()});
test.before(()=>swc.loadBindings());
test.after(()=>dom.window.close());
async function mount(t,name,{fetchImpl,recaptcha,props={}}={}) {
  const calls=[],timers=[];
  const router={push:url=>calls.push(url),replace:url=>calls.push(url),refresh:()=>{}};
  const source=fs.readFileSync(path.join(frontend,'components',`${name}.jsx`),'utf8');
  const compiled=await swc.transform(source,{filename:`${name}.jsx`,jsc:{parser:{syntax:'ecmascript',jsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
  const module={exports:{}};
  const mocks={
    'next/navigation':{useRouter:()=>router},
    'next/link':{__esModule:true,default:({children,...props})=>React.createElement('a',props,children)},
    '@/components/Protected.jsx':{__esModule:true,default:({children})=>children},
    '@/lib/recaptcha.cjs':recaptcha || {ensureRecaptcha:async()=>{},executeRecaptcha:async(_key,action)=>action},
  };
  global.fetch=fetchImpl||(async()=>response({authenticated:true,user:{id:1,email:'user@example.test',isAdmin:false}}));
  vm.runInNewContext(compiled.code,{module,exports:module.exports,require:name=>{
    if(name in mocks)return mocks[name];
    if(name.endsWith('.css'))return {};
    if(name.startsWith('@/'))return require(path.join(frontend,name.slice(2)));
    return require(name);
  },process:{env:{NEXT_PUBLIC_RECAPTCHA_SITE_KEY:'synthetic'}},window,document,fetch:(...args)=>global.fetch(...args),Event:window.Event,AbortController,console,
    setTimeout:(fn,ms)=>{if(ms===1500){timers.push(fn);return 0;}return setTimeout(fn,ms);},clearTimeout});
  const container=document.createElement('div');document.body.appendChild(container);const root=createRoot(container);
  await act(async()=>{root.render(React.createElement(module.exports.default,props));});
  t.after(async()=>{await act(async()=>root.unmount());container.remove();});
  return {container,calls,timers};
}
async function click(element) {await act(async()=>element.click());}
async function input(element,value) {
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(element,value);element.dispatchEvent(new window.Event('input',{bubbles:true}));});
}
async function submit(container) {await act(async()=>container.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));}

for (const kind of ['unknown', 'wrong', 'locked']) test(`login ${kind}: generic copy, retained form, no navigation`, async t => {
  const h = await mount(t, 'SignInForm', { fetchImpl: async () => response({ message: 'Invalid email or password.' }, 401) });
  await input(h.container.querySelector('#email'), 'test@example.test');
  await input(h.container.querySelector('input[autocomplete="current-password"], input[autocomplete="currentPassword"]'), 'synthetic-password1!');
  await submit(h.container);
  assert.match(h.container.textContent, /Unable to sign in\. Check your credentials or try again later\./);
  assert.doesNotMatch(h.container.textContent, /account locked|does not exist/i);
  assert.equal(h.container.querySelector('#email').value, 'test@example.test'); assert.deepEqual(h.calls, []);
});
for (const exists of [false, true]) test(`registration accepted existence=${exists}: truthful generic state, no automatic login`, async t => {
  const requests = [];
  const h = await mount(t, 'RegisterForm', { fetchImpl: async (url, options) => { requests.push({ url, options }); return response({ ok: true, message: 'Registration request accepted.' }, 202); } });
  await input(h.container.querySelector('input[autocomplete="name"]'), 'Synthetic');
  await input(h.container.querySelector('input[type="email"]'), 'test@example.test');
  await input(h.container.querySelector('input[autocomplete="newPassword"]'), 'synthetic-password1!');
  await submit(h.container);
  assert.match(h.container.querySelector('[role="status"]').textContent, /Request accepted\. If email delivery succeeds, enter the registration code sent to this address\. No account is created until verification\./);
  assert.doesNotMatch(h.container.textContent, /account was created|already registered|already exists/i);
  assert.equal(requests.length, 1); assert.equal(requests[0].url, '/api/register'); assert.deepEqual(h.calls, []);
  assert.equal(h.container.querySelector('input[type="password"]'), null);
});
for (const status of [429, 503]) test(`login infrastructure/rate ${status} never navigates`, async t => {
  const h = await mount(t, 'SignInForm', { fetchImpl: async () => response({ error: 'Authentication service temporarily unavailable.' }, status) });
  await input(h.container.querySelector('#email'), 'test@example.test');
  await input(h.container.querySelector('input[autocomplete="currentPassword"]'), 'synthetic-password1!'); await submit(h.container);
  assert.deepEqual(h.calls, []); assert.match(h.container.textContent, status === 429 ? /Too many sign-in attempts/ : /temporarily unavailable/);
});
test('malformed successful login cannot bypass OTP or navigate to dashboard', async t => {
  const h = await mount(t, 'SignInForm', { fetchImpl: async () => response({ ok: true }) });
  await input(h.container.querySelector('#email'), 'test@example.test');
  await input(h.container.querySelector('input[autocomplete="currentPassword"]'), 'synthetic-password1!'); await submit(h.container);
  assert.deepEqual(h.calls, []); assert.match(h.container.textContent, /could not be confirmed/);
});
for (const status of [429, 503, 200]) test(`registration unconfirmed ${status} retains form and never claims accepted`, async t => {
  const h = await mount(t, 'RegisterForm', { fetchImpl: async () => response({ error: 'Registration unavailable.' }, status) });
  await input(h.container.querySelector('input[autocomplete="name"]'), 'Synthetic');
  await input(h.container.querySelector('input[type="email"]'), 'test@example.test');
  await input(h.container.querySelector('input[autocomplete="newPassword"]'), 'synthetic-password1!'); await submit(h.container);
  assert.equal(h.container.querySelector('[role="status"]'), null);
  assert.equal(h.container.querySelector('input[type="email"]').value, 'test@example.test'); assert.deepEqual(h.calls, []);
});
for (const status of [200, 400, 429, 503]) test(`registration code completion ${status} never authenticates or redirects`, async t => {
  const requests = [];
  const h = await mount(t, 'RegisterForm', { fetchImpl: async (url, options) => {
    requests.push({ url, options });
    return url === '/api/register' ? response({ ok: true }, 202) : response(status === 200 ? { ok: true } : { error: 'Invalid or expired registration code.' }, status);
  } });
  await input(h.container.querySelector('input[autocomplete="name"]'), 'Synthetic');
  await input(h.container.querySelector('input[type="email"]'), 'test@example.test');
  await input(h.container.querySelector('input[autocomplete="newPassword"]'), 'synthetic-password1!'); await submit(h.container);
  await input(h.container.querySelector('input[autocomplete="one-time-code"]'), '123456'); await submit(h.container);
  assert.equal(requests.length, 2); assert.equal(requests[1].url, '/api/register/verify');
  assert.equal(requests[1].options.credentials, 'include'); assert.ok(requests[1].options.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(requests[1].options.body), { emailText: 'test@example.test', code: '123456', recaptchaToken: 'register' });
  assert.deepEqual(h.calls, []);
  if (status === 200) { assert.match(h.container.textContent, /Email verified\. Continue to sign in/); assert.equal(h.container.querySelector('form'), null); }
  else { assert.doesNotMatch(h.container.textContent, /Email verified/); assert.equal(h.container.querySelector('input[autocomplete="one-time-code"]').value, '123456'); }
});
test('registration retry is explicit, requests a fresh proof, and retains no password', async t => {
  let calls = 0;
  const h = await mount(t, 'RegisterForm', { fetchImpl: async () => { calls++; return response({ ok: true }, 202); } });
  await input(h.container.querySelector('input[autocomplete="name"]'), 'Synthetic');
  await input(h.container.querySelector('input[type="email"]'), 'test@example.test');
  await input(h.container.querySelector('input[autocomplete="newPassword"]'), 'synthetic-password1!'); await submit(h.container);
  await click([...h.container.querySelectorAll('button')].find(b => b.textContent.includes('Start a new')));
  assert.equal(calls, 1); assert.equal(h.container.querySelector('input[autocomplete="newPassword"]').value, '');
  assert.equal(h.container.querySelector('input[type="email"]').value, 'test@example.test');
});
