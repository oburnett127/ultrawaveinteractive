const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {createRequire}=require('node:module');
const express=require('express');
const {makeVerifier}=require('../../lib/verifyRecaptchaToken.cjs');
const {makeRateLimit}=require('../../middleware/securityRateLimit.cjs');
function load(file,deps){const full=path.resolve(__dirname,'../..',file),module={exports:{}},local=createRequire(full);vm.runInNewContext(fs.readFileSync(full,'utf8'),{module,require:n=>n in deps?deps[n]:local(n),process,Buffer,URLSearchParams,AbortSignal});return module.exports;}
function response(){return {statusCode:200,status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;},setHeader(){}};}
function route(file,deps){
 let handler;
 load(file,{express:{Router:()=>({post(_p,fn){handler=fn;}})},...deps});
 // The production legacy wrapper intentionally returns undefined. Wait for its
 // actual response (or next(error)), not for the wrapper's return value.
 return (req,res)=>new Promise((resolve,reject)=>{
  const json=res.json;
  res.json=function(body){const value=json.call(this,body);resolve();return value;};
  try {Promise.resolve(handler(req,res,reject)).catch(reject);} catch(error){reject(error);}
 });
}
// Inspect actual app registrations without connecting a provider or listening.
function wiring(){
 const calls=[],limits=[];const fakeApp={set(){},use(...args){calls.push(args);},get(){},post(...args){calls.push(args);}};
 const fakeExpress=()=>fakeApp;fakeExpress.raw=()=>()=>{};fakeExpress.json=()=>()=>{};fakeExpress.urlencoded=()=>()=>{};
 const full=path.resolve(__dirname,'../../app.cjs'),module={exports:{}};
 vm.runInNewContext(fs.readFileSync(full,'utf8'),{module,process,require(name){
  if(name==='express')return fakeExpress;
  if(name==='./lib/operations.cjs')return require('../../lib/operations.cjs');
  if(name==='cors'||name==='cookie-parser')return ()=>()=>{};
  if(name==='body-parser')return {raw:()=>()=>{}};
  if(name==='./middleware/securityRateLimit.cjs')return {makeRateLimit:cfg=>{limits.push(cfg);return {policy:cfg.name};}};
  if(name==='./utils/client-ip.cjs')return require('../../utils/client-ip.cjs');
  if(name==='./lib/redis.cjs')return {getRedis:async()=>{throw new Error('No network allowed');}};
  if(name==='./middleware/captureIngress.cjs')return require('../../middleware/captureIngress.cjs');
  if(name==='./lib/cloudflareNormalize.cjs'||name==='./lib/csp.cjs')return ()=>{};
  if(name.startsWith('./routes/'))return name;
  return {};
 }});
 return {calls,limits};
}
test('actual app mounts only active hardened OTP routes and correctly scoped recovery limiters',()=>{
 const {calls,limits}=wiring();
 const mounted=prefix=>calls.find(c=>c[0]===prefix);
 for(const [prefix,policy] of [['/api/auth/login','login'],['/api/register','register'],['/api/otp/init','otpInit'],['/api/otp/send','otpSend'],['/api/otp/resend','otpSend'],['/api/auth/verify-otp','otpVerify'],['/api/payment','payment'],['/api/change-password','changePassword']])assert.equal(mounted(prefix)[1].policy,policy);
 assert.equal(mounted('/api/auth/forgot-password')[1].policy,'forgotPasswordIp');assert.equal(mounted('/api/auth/forgot-password')[2].policy,'forgotPasswordEmail');
 assert.equal(mounted('/api/otp/start'),undefined);
 assert.ok(limits.every(c=>typeof c.clientIp==='function'));
 assert.deepEqual(limits.filter(c=>['login','otpSend','otpVerify'].includes(c.name)).map(c=>[c.name,c.limit,c.windowSeconds]),[['otpSend',5,300],['otpSend',5,300],['login',5,300],['otpVerify',6,300]]);
});
test('all sensitive policy wrappers fail closed with unavailable Redis',async()=>{
 const {POLICY}=require('../../middleware/securityRateLimit.cjs');
 for(const name of Object.keys(POLICY)){
  let next=false;const res=response();
  await makeRateLimit({name,limit:5,windowSeconds:60,redisProvider:async()=>{throw new Error('synthetic');}})({method:'POST'},res,()=>next=true);
  assert.equal(res.statusCode,503,name);assert.equal(next,false,name);
 }
});
for(const [file,body,action] of [
 ['routes/authLogin.route.cjs',{email:'user@example.test',password:'synthetic',recaptchaToken:'synthetic'},'login'],
 ['routes/register.route.cjs',{emailText:'user@example.test',password:'synthetic1!',recaptchaToken:'synthetic'},'register'],
 ['routes/forgotPassword.route.cjs',{email:'user@example.test',recaptchaToken:'synthetic'},'forgot_password'],
])test(`${file} uses strict shared expected action`,async()=>{
 let observed;const verifier=makeVerifier({env:{RECAPTCHA_SECRET_KEY:'synthetic'},fetchImpl:async()=>({ok:true,json:async()=>({success:true,action:'wrong',score:0.9,hostname:'ultrawaveinteractive.com'})})});
 const run=route(file,{'../lib/verifyRecaptchaToken.cjs':async(token,expected)=>{observed=expected;return verifier(token,expected);},'../lib/prisma.cjs':{user:{findUnique:async()=>{throw new Error('Must reject before database');}}},resend:{Resend:class{}}});
 const res=response();await run({body},res);assert.equal(observed,action);assert.equal(res.statusCode,400);
});
test('login rejects non-string credentials before provider or database access',async()=>{
 const run=route('routes/authLogin.route.cjs',{'../lib/prisma.cjs':{},'../lib/verifyRecaptchaToken.cjs':()=>{throw new Error('must not call');}});
 for(const value of [null,{},[],42])for(const body of [{email:value,password:'valid'},{email:'user@example.test',password:value}]){const res=response();await run({body},res);assert.equal(res.statusCode,400);}
});
test('registration rejects malformed account inputs without creating a user',async()=>{
 const run=route('routes/register.route.cjs',{'../lib/prisma.cjs':{},'../lib/verifyRecaptchaToken.cjs':async()=>({success:true})});
 for(const emailText of [null,{},[],42]){const res=response();await run({body:{emailText,password:'abc12345!',recaptchaToken:'synthetic'}},res);assert.equal(res.statusCode,400);}
});
