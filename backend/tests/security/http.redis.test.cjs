const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const {randomUUID,randomInt,randomBytes}=require('node:crypto');
const {createClient}=require('redis');
const express=require('express');
const bcrypt=require('bcrypt');
const auth=require('../../lib/authSession.cjs');
const {makePaymentIntegrity}=require('../../lib/paymentIntegrity.cjs');
const socket=process.env.SECURITY_TEST_REDIS_SOCKET;
if(!socket)test('HTTP security regression requires disposable Redis',{skip:true},()=>{});
else test('active HTTP login/OTP/session/logout and payment REVIEW authorization use real Redis',async t=>{
 assert.equal(socket,'/tmp/commit3-security/redis.sock');
 const redis=createClient({socket:{path:socket,reconnectStrategy:false}});redis.on('error',()=>{});await redis.connect();t.after(()=>redis.close());
 process.env.JWT_SECRET='synthetic-http-test-secret';
 const user={id:randomInt(100000,1000000000),email:`${randomUUID()}@example.test`,passwordHash:await bcrypt.hash('synthetic-password1!',4),isActive:true,isAdmin:false,failedLoginAttempts:0,lockoutUntil:null};
 const prisma={user:{findUnique:async({where})=>(where.id===user.id||where.email===user.email)?{...user}:null,update:async({data})=>Object.assign(user,data)},paymentAttempt:{findMany:async()=>[]}};
 // This suite exercises real Redis OTP/session wiring; M11 separately covers
 // the actual MySQL row lock. Model its two reads for this in-memory user.
 prisma.$transaction=fn=>fn({user:prisma.user,$queryRaw:async parts=>parts.join('').includes('UTC_TIMESTAMP')?[{now:new Date()}]:[{...user}]});
 const messages=[];
 const sessions={...auth,getAuthSession:token=>auth.getAuthSession(token,redis)};
 const deps={
  '../lib/redis.cjs':{getRedis:async()=>redis},'./lib/redis.cjs':{getRedis:async()=>redis},
  '../lib/prisma.cjs':prisma,'../lib/authSession.cjs':sessions,
  '../lib/verifyRecaptchaToken.cjs':async(token,action)=>({success:token==='synthetic',action}),
  '../lib/sendOtpEmail.cjs':{sendOtpEmail:async(email,code)=>{messages.push({email,code});return {data:{id:'synthetic-email'}};}},
  '../lib/paymentRuntime.cjs':{service:makePaymentIntegrity({prisma})},
 };
 function load(relative){const full=path.resolve(__dirname,'../..',relative),local=createRequire(full),module={exports:{}};vm.runInNewContext(fs.readFileSync(full,'utf8'),{module,exports:module.exports,require:n=>n in deps?deps[n]:local(n),process,Buffer,URLSearchParams,AbortSignal});return module.exports;}
 deps['../guards/requireOtpVerified.cjs']=load('guards/requireOtpVerified.cjs');
 const active=['authLogin','authVerifyOtp','authLogout','authMe','otpInit','otpSend','payment'];
 for(const name of active)deps[`./routes/${name}.route.cjs`]=load(`routes/${name}.route.cjs`);
 deps['./authMe.route.cjs']=deps['./routes/authMe.route.cjs'];
 deps['./routes/authStatus.route.cjs']=load('routes/authStatus.route.cjs');
 deps['./otpSend.route.cjs']=deps['./routes/otpSend.route.cjs'];
 deps['./routes/resendOtp.route.cjs']=load('routes/resendOtp.route.cjs');
 const source=fs.readFileSync(path.resolve(__dirname,'../../app.cjs'),'utf8');
 for(const [,name] of source.matchAll(/require\("(\.\/routes\/[^"\n]+)"\)/g))if(!(name in deps))deps[name]=express.Router();
 const app=load('app.cjs');
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
 const base=`http://127.0.0.1:${server.address().port}`;
 // The immediate trusted proxy supplies a unique, valid client address per test.
 const clientIp=`2001:db8:${randomBytes(12).toString('hex').match(/.{4}/g).join(':')}`;
 async function request(url,body,cookie=''){
  const response=await fetch(base+url,{method:body?'POST':'GET',headers:{Origin: process.env.FRONTEND_URL || 'http://localhost:3000','Content-Type':'application/json','Cookie':cookie,'User-Agent':'synthetic','X-Forwarded-For':clientIp},body:body?JSON.stringify(body):undefined});
  return {status:response.status,body:await response.json(),cookies:response.headers.getSetCookie()};
 }
 assert.equal((await request('/api/auth/me')).status,401);
 const login=await request('/api/auth/login',{email:user.email,password:'synthetic-password1!',recaptchaToken:'synthetic'});
 assert.equal(login.status,200);assert.equal(login.body.requiresOtp,true);assert.equal(login.cookies.some(c=>c.startsWith('token=')),false);
 const preauth=login.cookies.find(c=>c.startsWith('otp_session=')).split(';')[0];
 const init=await request('/api/otp/init',{},preauth);assert.equal(init.status,200);
 const send=await request('/api/otp/send',{nonce:init.body.nonce,recaptchaToken:'synthetic'},preauth);assert.equal(send.status,200);assert.equal(messages.length,1);
 for(const endpoint of ['/api/otp/resend','/api/otp/resend/resend-otp']){
  const fresh=await request('/api/otp/init',{},preauth);
  const resend=await request(endpoint,{nonce:fresh.body.nonce,recaptchaToken:'synthetic'},preauth);
  assert.equal(resend.status,429);assert.equal(messages.length,1);
 }
 const verification=await Promise.all([1,2].map(()=>request('/api/auth/verify-otp',{code:messages[0].code,recaptchaToken:'synthetic'},preauth)));
 assert.equal(verification.filter(v=>v.status===200).length,1);
 const token=verification.find(v=>v.status===200).cookies.find(c=>c.startsWith('token=')).split(';')[0];
 assert.equal((await request('/api/auth/me',undefined,token)).body.user.id,user.id);
 assert.equal((await request('/api/payment/review',undefined,token)).status,403);
 user.isAdmin=true;assert.equal((await request('/api/payment/review',undefined,token)).status,200);
 user.isAdmin=false;assert.equal((await request('/api/payment/review',undefined,token)).status,403);
 assert.equal((await request('/api/auth/logout',{},token)).status,200);
 assert.equal((await request('/api/auth/me',undefined,token)).status,401);
 assert.equal((await request('/api/auth/status',undefined,token)).status,401);
 assert.equal((await request('/api/payment/review',undefined,token)).status,401);
});
