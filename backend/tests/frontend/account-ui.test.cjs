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
const {logout,currentUser} = require('../../../frontend/lib/accountApi.cjs');
const {makeRecaptchaClient} = require('../../../frontend/lib/recaptcha.cjs');
const frontend = path.resolve(__dirname,'../../../frontend');
const response = (body,status=200) => ({ok:status>=200&&status<300,status,json:async()=>body,headers:new Headers()});
const gate = () => {let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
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

for(const failure of ['network','503','bad-contract'])test(`logout helper rejects ${failure} without false success`,async()=>{
  await assert.rejects(logout(async(url,options)=>{
    assert.equal(url,'/api/auth/logout');assert.equal(options.credentials,'include');
    if(failure==='network')throw new Error('private-network');
    return response({success:failure!=='bad-contract'},failure==='503'?503:200);
  }),/may still be signed in/);
});
test('logout helper waits for confirmed backend success',async()=>{
  const pending=gate();let done=false;const work=logout(()=>pending.promise).then(()=>done=true);
  assert.equal(done,false);pending.resolve(response({success:true}));await work;assert.equal(done,true);
});
test('current user distinguishes anonymity from unavailable authentication',async()=>{
  assert.equal(await currentUser(async()=>response({authenticated:false},401)),null);
  await assert.rejects(currentUser(async()=>response({},503)));
  const user={id:1,email:'user@example.test',isAdmin:true};assert.deepEqual(await currentUser(async()=>response({authenticated:true,user})),user);
});
for(const name of ['Header','SignOutConfirm'])for(const outcome of ['success','503','network'])test(`${name} only changes signed-in UI after confirmed logout: ${outcome}`,async t=>{
  const pending=gate();let requested=0;
  const h=await mount(t,name,{fetchImpl:async(url,options)=>{
    if(url==='/api/auth/me')return response({authenticated:true,user:{id:1,email:'user@example.test',isAdmin:false}});
    assert.equal(url,'/api/auth/logout');assert.equal(options.credentials,'include');requested++;return pending.promise;
  }});
  const button=[...h.container.querySelectorAll('button')].find(b=>b.textContent.includes('Sign Out'));
  await click(button);assert.equal(requested,1);assert.equal(h.calls.length,0);
  await act(async()=>{pending.resolve(outcome==='network'?Promise.reject(new Error('network')):response({success:true},outcome==='503'?503:200));});
  if(outcome==='success')assert.deepEqual(h.calls,['/signin']);
  else {assert.deepEqual(h.calls,[]);assert.match(h.container.textContent,/may still be signed in/);if(name==='Header')assert.match(h.container.textContent,/user@example.test/);}
});
test('Header ignores an older authentication response arriving after confirmed logout',async t=>{
  const stale=gate();let inspections=0;
  const h=await mount(t,'Header',{fetchImpl:async url=>{
    if(url==='/api/auth/logout')return response({success:true});
    inspections++;
    if(inspections===1)return response({authenticated:true,user:{id:1,email:'user@example.test'}});
    if(inspections===2)return stale.promise;
    return response({authenticated:false},401);
  }});
  await act(async()=>window.dispatchEvent(new window.Event('auth-changed')));
  await click([...h.container.querySelectorAll('button')].find(b=>b.textContent.includes('Sign Out')));
  await act(async()=>stale.resolve(response({authenticated:true,user:{id:1,email:'user@example.test'}})));
  assert.deepEqual(h.calls,['/signin']);assert.doesNotMatch(h.container.textContent,/user@example.test/);
});
for(const outcome of ['success','invalid','server','network'])test(`reset form posts bearer token and unchanged password in JSON; ${outcome}`,async t=>{
  const pending=gate(),requests=[],password=' abc1234! ';
  const h=await mount(t,'ResetPasswordForm',{props:{token:'a'.repeat(64)},fetchImpl:async(url,options)=>{requests.push({url,options});return pending.promise;}});
  await input(h.container.querySelector('#newPassword'),password);await input(h.container.querySelector('#confirmPassword'),password);await submit(h.container);
  assert.equal(requests.length,1);assert.equal(requests[0].url,'/api/auth/reset-password');
  assert.deepEqual(JSON.parse(requests[0].options.body),{token:'a'.repeat(64),newPassword:password,recaptchaToken:'reset_password'});
  assert.equal(h.calls.length,0);assert.equal(h.timers.length,0);
  await act(async()=>{pending.resolve(outcome==='network'?Promise.reject(new Error('network')):response(outcome==='success'?{ok:true,message:'Password reset. Sign in.'}:{ok:false,error:'Request a new reset link.'},outcome==='success'?200:outcome==='invalid'?400:503));});
  if(outcome==='success'){assert.equal(h.timers.length,1);h.timers[0]();assert.deepEqual(h.calls,['/signin']);}
  else {assert.equal(h.timers.length,0);assert.deepEqual(h.calls,[]);assert.ok(h.container.querySelector('form').textContent.includes(outcome==='network'?'network':'Request a new reset link'));}
});
for(const outcome of ['success','failure'])test(`change-password form awaits credential replacement before redirect: ${outcome}`,async t=>{
  const pending=gate(),requests=[];
  const h=await mount(t,'ChangePasswordClient',{fetchImpl:async(url,options)=>{requests.push({url,options});return pending.promise;}});
  await input(h.container.querySelector('#currentPassword'),' original-password1! ');
  await input(h.container.querySelector('#newPassword'),' replacement-password2! ');
  await input(h.container.querySelector('#confirmNewPassword'),' replacement-password2! ');
  await submit(h.container);
  assert.equal(h.calls.length,0);assert.equal(requests[0].url,'/api/change-password');
  assert.deepEqual(JSON.parse(requests[0].options.body),{currentPassword:' original-password1! ',newPassword:' replacement-password2! ',recaptchaToken:'change_password'});
  await act(async()=>pending.resolve(response(outcome==='success'?{ok:true,message:'Sign in again.'}:{ok:false,error:'Unable to update password.'},outcome==='success'?200:503)));
  assert.deepEqual(h.calls,outcome==='success'?['/signin']:[]);
  if(outcome==='failure')assert.match(h.container.textContent,/Unable to update password/);
});
for(const outcome of ['accepted','failure'])test(`forgot-password form displays the truthful recovery response: ${outcome}`,async t=>{
  const h=await mount(t,'ForgotPasswordForm',{fetchImpl:async(url,options)=>{
    assert.equal(url,'/api/auth/forgot-password');assert.deepEqual(JSON.parse(options.body),{email:'user@example.test',recaptchaToken:'forgot_password'});
    return response(outcome==='accepted'?{ok:true,message:'Request received. Delivery is not guaranteed.'}:{ok:false,error:'Try again later.'},outcome==='accepted'?200:503);
  }});
  await input(h.container.querySelector('#email'),'user@example.test');await submit(h.container);
  assert.match(h.container.textContent,outcome==='accepted'?/Delivery is not guaranteed/:/Try again later/);
  assert.deepEqual(h.calls,[]);
});
for(const mode of ['direct','reload','missing','expired','captcha-failed'])test(`OTP page ${mode} loads ceremony and reCAPTCHA independently without sending email`,async t=>{
  const readiness=gate(),requests=[];let ensured=0,executed=0;
  const captcha={ensureRecaptcha:()=>{ensured++;return readiness.promise;},executeRecaptcha:async()=>{executed++;return 'otp';}};
  const h=await mount(t,'VerifyOTPForm',{recaptcha:captcha,fetchImpl:async(url,options)=>{
    requests.push({url,options});assert.equal(url,'/api/otp/status');
    return response({ok:true,codeSent:mode==='reload',cooldownRemaining:mode==='reload'?30:0},['missing','expired'].includes(mode)?401:200);
  }});
  assert.equal(ensured,1);assert.equal(executed,0);assert.equal(requests.length,1);assert.equal(requests[0].options.credentials,'include');
  assert.ok([...h.container.querySelectorAll('button')].every(b=>b.disabled));
  await act(async()=>readiness.resolve(mode==='captcha-failed'?Promise.reject(new Error('Verification failed to load.')):undefined));
  assert.equal(executed,0);assert.equal(requests.length,1);
  if(['missing','expired'].includes(mode)){assert.match(h.container.textContent,/Sign in again/);assert.ok([...h.container.querySelectorAll('button')].every(b=>b.disabled));}
  if(mode==='captcha-failed')assert.match(h.container.textContent,/failed to load/);
  if(mode==='reload')assert.match(h.container.textContent,/Resend in 30s/);
  assert.equal(h.container.querySelector('a').getAttribute('href'),'/signin');
});
test('OTP send and verify work on direct load without a login-page script',async t=>{
  const requests=[];
  const h=await mount(t,'VerifyOTPForm',{fetchImpl:async(url,options)=>{
    requests.push({url,options});
    if(url==='/api/otp/status')return response({ok:true,codeSent:false,cooldownRemaining:0});
    if(url==='/api/otp/init')return response({nonce:'synthetic-nonce'});
    if(url==='/api/otp/send')return response({ok:true,cooldownRemaining:30});
    if(url==='/api/auth/verify-otp')return response({ok:true,authenticated:true});
    throw new Error('Unexpected endpoint');
  }});
  await click([...h.container.querySelectorAll('button')].find(b=>b.textContent==='Send code'));
  assert.deepEqual(requests.map(r=>r.url),['/api/otp/status','/api/otp/init','/api/otp/send']);
  assert.deepEqual(JSON.parse(requests[2].options.body),{nonce:'synthetic-nonce',recaptchaToken:'otp'});
  await input(h.container.querySelector('#otp'),'123456');await submit(h.container);
  assert.deepEqual(h.calls,['/dashboard']);assert.deepEqual(JSON.parse(requests[3].options.body),{code:'123456',recaptchaToken:'otp'});
});
test('reCAPTCHA direct loader waits for script and ready; concurrent calls insert one script',async()=>{
  const doc=document.implementation.createHTMLDocument(),win={};let ready,executed=0;
  const client=makeRecaptchaClient({getWindow:()=>win,getDocument:()=>doc});
  const a=client.ensure('key'),b=client.ensure('key');assert.equal(a,b);assert.equal(doc.scripts.length,1);
  const execution=client.execute('key','otp');assert.equal(executed,0);
  win.grecaptcha={ready:fn=>ready=fn,execute:async(key,{action})=>{executed++;assert.equal(action,'otp');return 'synthetic-token';}};
  doc.scripts[0].dispatchEvent(new window.Event('load'));assert.equal(executed,0);ready();
  assert.equal(await execution,'synthetic-token');assert.equal(executed,1);
});
for(const mode of ['script-error','load-timeout','ready-timeout','execute-timeout'])test(`reCAPTCHA ${mode} has bounded error state`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const doc=document.implementation.createHTMLDocument(),win={};
  if(mode==='ready-timeout')win.grecaptcha={ready:()=>{},execute:()=>{throw new Error('must not execute');}};
  if(mode==='execute-timeout')win.grecaptcha={ready:fn=>fn(),execute:()=>new Promise(()=>{})};
  const client=makeRecaptchaClient({getWindow:()=>win,getDocument:()=>doc,timeoutMs:100});
  const pending=mode==='execute-timeout'?client.execute('key','otp'):client.ensure('key');
  const rejected=assert.rejects(pending,/failed to load|timed out/);
  if(mode==='script-error')doc.scripts[0].dispatchEvent(new window.Event('error'));
  else {for(let i=0;i<5;i++)await Promise.resolve();t.mock.timers.tick(100);}
  await rejected;
});

test('failed reCAPTCHA script is replaced and retry succeeds', async () => {
  const doc=document.implementation.createHTMLDocument(),win={};
  const client=makeRecaptchaClient({getWindow:()=>win,getDocument:()=>doc});
  const first=client.ensure('key'), failed=doc.scripts[0];
  failed.dispatchEvent(new window.Event('error'));
  await assert.rejects(first,/failed to load/);
  const retry=client.ensure('key');
  assert.equal(doc.scripts.length,1); assert.notEqual(doc.scripts[0],failed);
  win.grecaptcha={ready:fn=>fn(),execute:async()=> 'fresh-token'};
  doc.scripts[0].dispatchEvent(new window.Event('load'));
  await retry; assert.equal(await client.execute('key','login'),'fresh-token');
});
test('already-loaded reCAPTCHA works without another script load event', async () => {
  const doc=document.implementation.createHTMLDocument();
  const script=doc.createElement('script');script.src='https://www.google.com/recaptcha/api.js?render=key';doc.head.appendChild(script);
  const win={grecaptcha:{ready:fn=>fn(),execute:async()=> 'fresh-token'}};
  const client=makeRecaptchaClient({getWindow:()=>win,getDocument:()=>doc});
  assert.equal(await client.execute('key','login'),'fresh-token');assert.equal(doc.scripts.length,1);
});
test('same-tick login submissions execute once; transient failure permits fresh retry', async t => {
  const pending=gate();let executions=0,requests=0;
  const h=await mount(t,'SignInForm',{recaptcha:{executeRecaptcha:()=>{executions++;return executions===1?pending.promise:Promise.resolve('fresh');}},fetchImpl:async()=>{requests++;return response({ok:true,requiresOtp:true});}});
  await input(h.container.querySelector('#email'),'user@example.test');
  await input(h.container.querySelector('input[type="password"]'),'synthetic-password1!');
  await act(async()=>{
    const form=h.container.querySelector('form');
    for(let i=0;i<2;i++)form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  });
  assert.equal(executions,1);assert.equal(requests,0);
  await act(async()=>pending.resolve(Promise.reject(new Error('Verification unavailable'))));
  await submit(h.container);assert.equal(executions,2);assert.equal(requests,1);assert.deepEqual(h.calls,['/verifyotp']);
});
test('reCAPTCHA ready failure and execution rejection recover without caching tokens', async () => {
  const doc=document.implementation.createHTMLDocument();let broken=true,calls=0;
  const win={grecaptcha:{ready:fn=>{if(broken)throw Error('initialization');fn();},execute:async()=>{calls++;if(calls===1)throw Error('execution');return `token-${calls}`;}}};
  const client=makeRecaptchaClient({getWindow:()=>win,getDocument:()=>doc});
  await assert.rejects(client.ensure('key'),/failed to load/);broken=false;
  await assert.rejects(client.execute('key','login'),/Verification failed/);
  assert.equal(await client.execute('key','login'),'token-2');
  assert.equal(await client.execute('key','login'),'token-3');
});

for (const identity of ['admin', 'ordinary', 'anonymous', 'inactive', 'failure', 'string-role']) {
  test(`blog controls respect canonical authentication: ${identity}`, async t => {
    let requests = 0;
    const h = await mount(t, 'BlogAdminControls', {props:{postId:'post /?#'}, fetchImpl:async (url, options) => {
      requests++;
      assert.equal(url, '/api/auth/me');
      assert.equal(options.credentials, 'include');
      assert.equal(options.cache, 'no-store');
      if (identity === 'failure') throw Error('Unavailable');
      // Inactive accounts receive 401 from the canonical endpoint, not a user.
      if (['anonymous', 'inactive'].includes(identity)) return response({authenticated:false}, 401);
      return response({authenticated:true,user:{id:1,isAdmin:identity === 'string-role' ? 'ADMIN' : identity === 'admin'}});
    }});
    const links = [...h.container.querySelectorAll('a')];
    assert.equal(requests, 1);
    assert.deepEqual(links.map(a => a.textContent.trim()), identity === 'admin' ? ['Edit Post', 'Delete Post'] : []);
    if (identity === 'admin') assert.deepEqual(links.map(a => a.getAttribute('href')), ['/admin/blog/edit/post%20%2F%3F%23', '/admin/blog/delete/post%20%2F%3F%23']);
  });
}

test('blog controls follow login/logout, hide during lookup and ignore stale responses', async t => {
  let result = response({authenticated:false}, 401), requests = 0;
  const h = await mount(t, 'BlogAdminControls', {props:{postId:'post-id'}, fetchImpl:async () => {requests++;return result;}});
  const changed = async () => act(async () => window.dispatchEvent(new window.Event('auth-changed')));
  assert.equal(h.container.textContent, '');
  result = response({authenticated:true,user:{isAdmin:true}});
  await changed();
  assert.equal(h.container.querySelectorAll('a').length, 2);
  const stale = gate(); result = stale.promise;
  await changed();
  assert.equal(h.container.textContent, '');
  result = response({authenticated:false}, 401);
  await changed();
  await act(async () => stale.resolve(response({authenticated:true,user:{isAdmin:true}})));
  assert.equal(h.container.textContent, '');
  result = response({authenticated:true,user:{isAdmin:true}});
  await changed();
  assert.equal(h.container.querySelectorAll('a').length, 2);
  result = response({}, 503);
  await changed();
  assert.equal(h.container.textContent, '');
  assert.equal(requests, 6);
});

test('blog controls require a post ID', async t => {
  const h = await mount(t, 'BlogAdminControls', {fetchImpl:async () => response({authenticated:true,user:{isAdmin:true}})});
  assert.equal(h.container.textContent, '');
});

test('blog page still renders post content and passes its database ID to controls', async () => {
  const source = fs.readFileSync(path.join(frontend, 'app/blog/[slug]/page.jsx'), 'utf8');
  const compiled = await swc.transform(source, {filename:'page.jsx',jsc:{parser:{syntax:'ecmascript',jsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
  const module = {exports:{}};
  const Controls = () => null;
  const post = {id:'database-id',slug:'sample',title:'Sample article',content:'<p>Article body</p>',createdAt:'2026-01-01T00:00:00Z'};
  vm.runInNewContext(compiled.code, {module,exports:module.exports,require:name => {
    if (name.endsWith('.css')) return {};
    if (name === '@/components/BlogAdminControls') return {__esModule:true,default:Controls};
    if (name === '@/lib/productionConfig.cjs') return {validateFrontendConfig:() => ({backendOrigin:'https://backend.test',siteOrigin:'https://example.test'})};
    if (name === 'next/server') return {connection: async () => {}};
    if (name === 'next/cache') return {unstable_cache: fn => fn};
    if (name === 'next/navigation') return {notFound:() => {throw Error('not found');}};
    if (name === 'next/link') return {__esModule:true,default:'a'};
    if (name.startsWith('@/')) return require(path.join(frontend,name.slice(2)));
    return require(name);
  },fetch:async () => response(post),process:{env:{BACKEND_INTERNAL_URL:'https://backend.test',NEXT_PUBLIC_SITE_URL:'https://example.test'}},AbortController,setTimeout,clearTimeout,URL,console});
  const tree = await module.exports.default({params:Promise.resolve({slug:'sample'})});
  let control;
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === Controls) control = node;
    React.Children.forEach(node.props?.children, visit);
  }
  visit(tree);
  assert.equal(control.props.postId, post.id);
  const html = require('react-dom/server').renderToStaticMarkup(tree);
  assert.match(html, /Sample article/);
  assert.match(html, /<p>Article body<\/p>/);
});
