const test = require('node:test');
const assert = require('node:assert/strict');
const { makeVerifier } = require('../../lib/verifyRecaptchaToken.cjs');
const good = {success:true,action:'login',score:0.9,hostname:'ultrawaveinteractive.com'};
const env = {RECAPTCHA_SECRET_KEY:'synthetic-secret',NODE_ENV:'production'};
for (const [name,patch,expected] of [
 ['valid',{},true],['false success',{success:false},false],['truthy success',{success:1},false],
 ['low score',{score:0.49},false],['boundary',{score:0.5},true],['wrong action',{action:'payment'},false],
 ['missing action',{action:undefined},false],['wrong hostname',{hostname:'attacker.test'},false],
 ['missing hostname',{hostname:undefined},false],['string score',{score:'0.9'},false],
 ['missing score',{score:undefined},false],['NaN score',{score:NaN},false],['score above one',{score:1.1},false],
]) test(`reCAPTCHA ${name}`,async()=> {
 const verify=makeVerifier({env,fetchImpl:async(_url,options)=>{
  assert.ok(options.signal); assert.equal(new URLSearchParams(options.body).get('response'),'synthetic');
  return {ok:true,json:async()=>({...good,...patch})};
 }});
 assert.equal((await verify('synthetic','login')).success,expected);
});
for (const data of [null,[],true,'bad']) test(`reCAPTCHA malformed response ${JSON.stringify(data)}`,async()=> {
 assert.equal((await makeVerifier({env,fetchImpl:async()=>({ok:true,json:async()=>data})})('synthetic','login')).success,false);
});
for (const mode of ['network','JSON','HTTP']) test(`reCAPTCHA ${mode} failure is sanitized`,async()=> {
 const result=await makeVerifier({env,fetchImpl:async()=>{
  if(mode==='network')throw new Error('private-provider-secret');
  return {ok:mode!=='HTTP',json:async()=>{throw new Error('private-provider-secret');}};
 }})('synthetic','login');
 assert.deepEqual(result,{success:false,error:'verification-unavailable'});
});
test('reCAPTCHA timeout aborts request',async()=> {
 let aborted=false;
 const verify=makeVerifier({env,timeoutMs:10,fetchImpl:(_url,{signal})=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>resolve({ok:false}),1000);
  signal.addEventListener('abort',()=>{aborted=true;clearTimeout(timer);reject(signal.reason);},{once:true});
 })});
 assert.equal((await verify('synthetic','login')).success,false); assert.equal(aborted,true);
});
test('reCAPTCHA invalid inputs/configuration fail before provider call',async()=> {
 let calls=0;
 for(const token of [null,{},[],42,'','x'.repeat(8193)]) assert.equal((await makeVerifier({env,fetchImpl:async()=>{calls++;}})(token,'login')).success,false);
 for(const config of [{RECAPTCHA_SECRET_KEY:''},{RECAPTCHA_MIN_SCORE:'bad'},{RECAPTCHA_MIN_SCORE:'0.1'},{RECAPTCHA_ALLOWED_HOSTNAMES:'*'},{RECAPTCHA_ALLOWED_HOSTNAMES:'localhost'}])
  assert.equal((await makeVerifier({env:{...env,...config},fetchImpl:async()=>{calls++;}})('synthetic','login')).success,false);
 assert.equal(calls,0);
});
test('development localhost acceptance is explicit, never a bypass',async()=> {
 const fetchImpl=async()=>({ok:true,json:async()=>({...good,hostname:'localhost'})});
 assert.equal((await makeVerifier({env:{...env,NODE_ENV:'development'},fetchImpl})('x','login')).success,false);
 assert.equal((await makeVerifier({env:{...env,NODE_ENV:'development',RECAPTCHA_ALLOWED_HOSTNAMES:'localhost'},fetchImpl})('x','login')).success,true);
});

for (const code of ['timeout-or-duplicate', 'invalid-input-response', 'invalid-input-secret', 'internal-error']) test(`provider error ${code} is classified`, async () => {
 const result = await makeVerifier({env,fetchImpl:async()=>({ok:true,json:async()=>({success:false,'error-codes':[code]})})})('synthetic','login');
 assert.equal(result.error, ['invalid-input-secret','internal-error'].includes(code) ? 'verification-unavailable' : 'verification-failed');
});
