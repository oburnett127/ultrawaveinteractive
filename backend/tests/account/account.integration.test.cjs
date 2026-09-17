const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {createRequire} = require('node:module');
const {randomUUID, randomBytes} = require('node:crypto');
const {createClient} = require('redis');
const {PrismaClient} = require('@prisma/client');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const express = require('express');
const auth = require('../../lib/authSession.cjs');
const otp = require('../../utils/otpSessions.cjs');
const reset = require('../../lib/passwordReset.cjs');
const {credentialFingerprint} = require('../../lib/credential.cjs');
const {makeVerifier} = require('../../lib/verifyRecaptchaToken.cjs');
const socket = process.env.SECURITY_TEST_REDIS_SOCKET;
const url = process.env.ACCOUNT_TEST_DATABASE_URL;
if (!socket || !url) test('account integration requires explicit disposable Redis and MySQL', {skip:true}, () => {});
else test('mounted account flows with real Redis and MySQL', {timeout:120000}, async t => {
  assert.equal(socket, '/tmp/commit3-security/redis.sock');
  const parsed = new URL(url);
  assert.equal(parsed.pathname, '/account_security_test');
  assert.equal(parsed.searchParams.get('socket'), '/tmp/commit4-mysql/mysql.sock');
  const db = new PrismaClient({datasources:{db:{url}}, log:[]});
  const redis = createClient({socket:{path:socket,reconnectStrategy:false},disableOfflineQueue:true});
  redis.on('error', () => {}); await redis.connect();
  t.after(async () => { await db.$disconnect(); await redis.close(); });
  process.env.NODE_ENV = 'production';
  process.env.FRONTEND_URL = 'https://ultrawaveinteractive.com';
  process.env.JWT_SECRET = 'synthetic-account-test-secret';
  let mailResult, updateHook, evalHook, cleanupFailure, loginHook;
  const emails = [], logs = [], actions = [], updates = [];
  const redisProxy = new Proxy(redis, {get(target, prop) {
    if (prop === 'eval') return async (script, args) => { if (evalHook) await evalHook(script,args); return target.eval(script,args); };
    if (prop === 'set') return async (...args) => {
      if (cleanupFailure && args[0].startsWith('auth:epoch:')) {
        if (cleanupFailure === 'ack') await target.set(...args);
        throw new Error('synthetic-private-store-failure');
      }
      return target.set(...args);
    };
    return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop];
  }});
  const prisma = {$transaction: (...args) => db.$transaction(...args), user:{
    findUnique: args => db.user.findUnique(args),
    create: args => db.user.create(args),
    update: async args => { if (loginHook) await loginHook(args); return db.user.update(args); },
    updateMany: async args => { updates.push(args); if (updateHook) return updateHook(args); return db.user.updateMany(args); },
  }};
  const verifier = makeVerifier({env:{RECAPTCHA_SECRET_KEY:'synthetic',RECAPTCHA_ALLOWED_HOSTNAMES:'example.test'}, fetchImpl:async (_url,{body}) => {
    const token = new URLSearchParams(body).get('response');
    const [action, failure] = token.split(':');
    return {ok:true,json:async()=>({success:true,action:failure==='action'?'wrong':action,hostname:failure==='host'?'wrong.test':'example.test',score:failure==='score'?0.1:0.9})};
  }});
  const deps = {
    '../lib/prisma.cjs':prisma,
    '../lib/redis.cjs':{getRedis:async()=>redisProxy}, './lib/redis.cjs':{getRedis:async()=>redisProxy},
    '../lib/logger.cjs':{error:(...v)=>logs.push(v),info:()=>{},warn:()=>{}}, './logger.cjs':{error:(...v)=>logs.push(v)},
    '../lib/authSession.cjs':{...auth,getAuthSession:token=>auth.getAuthSession(token,redisProxy)},
    '../lib/verifyRecaptchaToken.cjs':async (token,action) => {actions.push(action);return verifier(token,action);},
    '../lib/sendRegistrationEmail.cjs':{sendRegistrationEmail:async(to,code)=>{emails.push({to,code});return {data:{id:'synthetic-registration'}};}},
    '../lib/sendOtpEmail.cjs':{sendOtpEmail:async(to,code)=>{emails.push({to,code});return {data:{id:'synthetic-otp'}};}},
    resend:{Resend:class {emails={send:async message=>{emails.push(message);if(mailResult instanceof Error)throw mailResult;return mailResult;}}}},
  };
  function load(relative) {
    const full = path.resolve(__dirname,'../..',relative), local = createRequire(full), module = {exports:{}};
    vm.runInNewContext(fs.readFileSync(full,'utf8'),{module,exports:module.exports,require:n=>n in deps?deps[n]:local(n),process,Buffer,AbortSignal,URLSearchParams});
    return module.exports;
  }
  deps['./passwords.cjs'] = {...require('../../lib/passwords.cjs'), comparePassword: async (...args) => {
    const matches = await require('../../lib/passwords.cjs').comparePassword(...args);
    if (loginHook) await loginHook();
    return matches;
  }};
  deps['../lib/loginAttempts.cjs'] = load('lib/loginAttempts.cjs');
  deps['../lib/replacePassword.cjs'] = load('lib/replacePassword.cjs');
  deps['../guards/requireOtpVerified.cjs'] = load('guards/requireOtpVerified.cjs');
  const guard = deps['../guards/requireOtpVerified.cjs'];
  for (const name of ['authLogin','authLogout','authMe','authVerifyOtp','otpInit','otpSend','otpStatus','forgotPassword','resetPassword','changePassword','register','registerVerify']) deps[`./routes/${name}.route.cjs`] = load(`routes/${name}.route.cjs`);
  deps['./routes/authStatus.route.cjs'] = deps['./routes/authMe.route.cjs'];
  deps['./routes/resendOtp.route.cjs'] = deps['./routes/otpSend.route.cjs'];
  for (const [,name] of fs.readFileSync(path.resolve(__dirname,'../../app.cjs'),'utf8').matchAll(/require\("(\.\/routes\/[^"\n]+)"\)/g)) if (!(name in deps)) deps[name] = express.Router();
  const app = load('app.cjs');
  const server = app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function fixture() {
    mailResult={data:{id:'synthetic-mail'}}; updateHook=null; evalHook=null; cleanupFailure=null; loginHook=null;
    const password='original-password1!';
    const user=await db.user.create({data:{email:`${randomUUID()}@example.test`,passwordHash:await bcrypt.hash(password,4)}});
    const ip=`2001:db8:${randomBytes(12).toString('hex').match(/.{4}/g).join(':')}`;
    const request={ip,headers:{'user-agent':'synthetic-account'},cookies:{}};
    const epoch=await auth.getUserEpoch(user.id,redis);
    const tokens=await Promise.all([1,2].map(()=>auth.saveAuthSession(user.id,epoch,redis,credentialFingerprint(user.passwordHash))));
    const call=async (route, body, cookie='', headers={}) => {
      const res=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{Origin: process.env.FRONTEND_URL || 'http://localhost:3000','Content-Type':'application/json',Cookie:cookie,'User-Agent':request.headers['user-agent'],'X-Forwarded-For':ip,...headers},body:body===undefined?undefined:JSON.stringify(body)});
      for (const cookie of res.headers.getSetCookie()) {
        assert.match(cookie, /; HttpOnly/); assert.match(cookie, /; Secure/);
        assert.match(cookie, /; SameSite=Lax/); assert.match(cookie, /; Path=\/(?:;|$)/);
        assert.doesNotMatch(cookie, /; Domain=/i);
      }
      return {status:res.status,body:await res.json().catch(()=>({})),headers:res.headers,cookies:res.headers.getSetCookie()};
    };
    const issue=async () => { const token=reset.createResetToken();await reset.storeResetToken(redis,token,user);return token; };
    const redeem=(token,newPassword='replacement-password2!', recaptchaToken='reset_password')=>call('/api/auth/reset-password',{token,newPassword,recaptchaToken});
    const change=(body={})=>call('/api/change-password',{currentPassword:password,newPassword:'replacement-password2!',recaptchaToken:'change_password',...body},`token=${tokens[0]}`);
    return {user,password,request,epoch,tokens,call,issue,redeem,change,row:()=>db.user.findUnique({where:{id:user.id}})};
  }
  async function assertRevoked(h) {
    for(const token of h.tokens) {
      assert.equal(await guard.getUserFromToken({cookies:{token}}),null);
      assert.equal((await h.call('/api/auth/me',undefined,`token=${token}`)).status,401);
    }
  }
  const gate=()=>{let release;const promise=new Promise(r=>release=r);return {promise,release};};
  function barrier(n) { const g=gate();let count=0;return async()=>{if(++count===n)g.release();await g.promise;}; }

  await t.test('browser origin rejection preserves actual account, OTP, reset and registration authority', async () => {
    const h = await fixture(), token = await h.issue();
    const cookie = `token=${h.tokens[0]}`;
    const loginBody = {email:h.user.email,password:h.password,recaptchaToken:'login'};
    const beforeMail = emails.length;
    assert.equal((await h.call('/api/auth/login',loginBody,'',{Origin:'https://hostile.example'})).status,403);
    const login = await h.call('/api/auth/login',loginBody);
    const preauth = login.cookies.find(c=>c.startsWith('otp_session=')).split(';')[0];
    const init = await h.call('/api/otp/init',{},preauth);
    await h.call('/api/otp/send',{nonce:init.body.nonce,recaptchaToken:'otp'},preauth);
    const code = emails.at(-1).code;
    assert.equal((await h.call('/api/auth/verify-otp',{code,recaptchaToken:'otp'},preauth,{Origin:'null'})).status,403);
    assert.equal((await h.call('/api/auth/verify-otp',{code,recaptchaToken:'otp'},preauth)).status,200);
    for (const endpoint of ['/api/auth/logout','/api/change-password']) {
      assert.equal((await h.call(endpoint,{currentPassword:h.password,newPassword:'replacement-password2!',recaptchaToken:'change_password'},cookie,{Origin:'https://hostile.example'})).status,403);
      assert.ok(await guard.getUserFromToken({cookies:{token:h.tokens[0]}}));
    }
    assert.equal((await h.call('/api/auth/reset-password',{token,newPassword:'replacement-password2!',recaptchaToken:'reset_password'},'',{Origin:'https://hostile.example'})).status,403);
    assert.equal(await redis.exists(reset.resetKey(token)),1);
    const email = `${randomUUID()}@example.test`;
    const issued = await h.call('/api/register',{emailText:email,password:h.password,recaptchaToken:'register'});
    const pending = issued.cookies.find(c=>c.startsWith('registration_session=')).split(';')[0];
    const verification = {emailText:email,code:emails.at(-1).code,recaptchaToken:'register'};
    assert.equal((await h.call('/api/register/verify',verification,pending,{Origin:'https://hostile.example'})).status,403);
    assert.equal(await db.user.findUnique({where:{email}}),null);
    assert.equal((await h.call('/api/register/verify',verification,pending)).status,200);
    assert.equal((await h.redeem(token)).status,200);
    assert.ok(emails.length > beforeMail);
  });
  await t.test('forgot-password validates email, has anti-enumeration response, hashes storage, and binds immutable identity',async()=>{
    const h=await fixture();
    const result=await h.call('/api/auth/forgot-password',{email:` ${h.user.email.toUpperCase()} `,recaptchaToken:'forgot_password'});
    assert.equal(result.status,200);assert.match(result.headers.get('cache-control'),/private.*no-store/);
    const message=emails.at(-1),token=message.text.match(/reset-password\/([a-f0-9]{64})/)[1];
    const stored=await redis.get(reset.resetKey(token));
    assert.deepEqual(JSON.parse(stored),{userId:h.user.id,credential:credentialFingerprint(h.user.passwordHash)});
    assert.ok(await redis.ttl(reset.resetKey(token))<=1800);assert.ok(await redis.ttl(reset.resetKey(token))>1700);
    assert.equal(await redis.exists(`passwordReset:v2:${token}`),0);assert.ok(!stored.includes(token));assert.ok(!stored.includes(h.user.email));
    const unknown=await h.call('/api/auth/forgot-password',{email:`${randomUUID()}@example.test`,recaptchaToken:'forgot_password'});
    assert.deepEqual(unknown.body,result.body);
    await db.user.update({where:{id:h.user.id},data:{isActive:false}});
    assert.deepEqual((await h.call('/api/auth/forgot-password',{email:h.user.email,recaptchaToken:'forgot_password'})).body,result.body);
    assert.ok(actions.includes('forgot_password'));
  });
  for(const rejected of [{error:{message:'sensitive-provider-response'}},{data:{}},new Error('sensitive-provider-response')]) await t.test('rejected/unconfirmed reset email creates no token and preserves anti-enumeration',async()=>{
    const h=await fixture();mailResult=rejected;
    const result=await h.call('/api/auth/forgot-password',{email:h.user.email,recaptchaToken:'forgot_password'});
    const token=emails.at(-1).text.match(/reset-password\/([a-f0-9]{64})/)[1];
    assert.equal(await redis.exists(reset.resetKey(token)),0);
    assert.equal(result.status,200);
    const unknown=await h.call('/api/auth/forgot-password',{email:`${randomUUID()}@example.test`,recaptchaToken:'forgot_password'});
    assert.deepEqual(result.body,unknown.body);assert.doesNotMatch(JSON.stringify(result.body),/sensitive-provider/);
    assert.doesNotMatch(JSON.stringify(logs),/sensitive-provider|[a-f0-9]{64}/);
  });
  for(const email of [null,[],{},42,'not-an-email','x'.repeat(255)]) await t.test(`forgot rejects malformed email ${JSON.stringify(email).slice(0,25)}`,async()=>{
    const h=await fixture(),before=emails.length;
    assert.equal((await h.call('/api/auth/forgot-password',{email,recaptchaToken:'forgot_password'})).status,400);assert.equal(emails.length,before);
  });
  await t.test('mounted reset completes, clears browser cookies, invalidates all sessions, and lost-response retry cannot write',async()=>{
    const h=await fixture(),token=await h.issue(),before=updates.length;
    const result=await h.redeem(token);assert.equal(result.status,200);assert.equal(result.body.ok,true);
    assert.ok(result.cookies.some(c=>c.startsWith('token=;')));assert.ok(result.cookies.some(c=>c.startsWith('otp_session=;')));
    assert.equal(await bcrypt.compare('replacement-password2!',(await h.row()).passwordHash),true);await assertRevoked(h);
    assert.equal((await h.redeem(token,'another-password3!')).status,400);assert.equal(updates.length,before+1);
    assert.equal((await h.call('/api/auth',{token})).status,404);
  });
  await t.test('complete forgot email link to reset to new-password login and OTP authentication',async()=>{
    const h=await fixture();
    assert.equal((await h.call('/api/auth/forgot-password',{email:h.user.email,recaptchaToken:'forgot_password'})).status,200);
    const token=emails.at(-1).text.match(/reset-password\/([a-f0-9]{64})/)[1];
    assert.equal((await h.redeem(token)).status,200);
    assert.equal((await h.call('/api/auth/login',{email:h.user.email,password:h.password,recaptchaToken:'login'})).status,401);
    const login=await h.call('/api/auth/login',{email:h.user.email,password:'replacement-password2!',recaptchaToken:'login'});
    assert.equal(login.status,200);
    const cookie=login.cookies.find(c=>c.startsWith('otp_session=')).split(';')[0];
    const init=await h.call('/api/otp/init',{},cookie);
    assert.equal((await h.call('/api/otp/send',{nonce:init.body.nonce,recaptchaToken:'otp'},cookie)).status,200);
    const verified=await h.call('/api/auth/verify-otp',{code:emails.at(-1).code,recaptchaToken:'otp'},cookie);
    assert.equal(verified.status,200);
    const authenticatedCookie=verified.cookies.find(c=>c.startsWith('token=')).split(';')[0];
    assert.equal((await h.call('/api/auth/me',undefined,authenticatedCookie)).body.user.id,h.user.id);
    await assertRevoked(h);
  });
  await t.test('two simultaneous reset redemptions have exactly one winner before database persistence',async()=>{
    const h=await fixture(),token=await h.issue(),start=barrier(2),before=updates.length;
    evalHook=async (_script,args)=>{if(args.keys[0]===reset.resetKey(token))await start();};
    const results=await Promise.all([h.redeem(token),h.redeem(token,'different-password3!')]);
    assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.filter(r=>r.status===400).length,1);assert.equal(updates.length,before+1);
    assert.equal(await redis.exists(reset.resetKey(token)),0);
  });
  for(const token of [null,[],{},42,'','a'.repeat(63),'A'.repeat(64),'0'.repeat(64)]) await t.test('malformed or unknown token fails safely',async()=>{
    const h=await fixture(),before=updates.length;
    assert.equal((await h.redeem(token)).status,400);assert.equal(updates.length,before);
  });
  await t.test('expired token is not redeemable',async()=>{
    const h=await fixture(),token=await h.issue();await redis.pExpire(reset.resetKey(token),0);
    assert.equal((await h.redeem(token)).status,400);
  });
  for(const scenario of ['deleted','recreated','inactive','email-changed']) await t.test(`reset identity: ${scenario}`,async()=>{
    const h=await fixture(),token=await h.issue();let replacement;
    if(scenario==='deleted'||scenario==='recreated')await db.user.delete({where:{id:h.user.id}});
    if(scenario==='recreated')replacement=await db.user.create({data:{email:h.user.email,passwordHash:h.user.passwordHash}});
    if(scenario==='inactive')await db.user.update({where:{id:h.user.id},data:{isActive:false}});
    if(scenario==='email-changed')await db.user.update({where:{id:h.user.id},data:{email:`${randomUUID()}@example.test`}});
    assert.equal((await h.redeem(token)).status,scenario==='email-changed'?200:400);
    if(replacement)assert.equal((await db.user.findUnique({where:{id:replacement.id}})).passwordHash,h.user.passwordHash);
  });
  for(const failure of ['score','action','host']) for(const flow of ['reset','change']) await t.test(`${flow} integrates strict reCAPTCHA ${failure} rejection`,async()=>{
    const h=await fixture(),token=await h.issue(),before=updates.length;
    const result=flow==='reset'?await h.redeem(token,'replacement-password2!',`reset_password:${failure}`):await h.change({recaptchaToken:`change_password:${failure}`});
    assert.equal(result.status,400);assert.equal(updates.length,before);assert.equal(await redis.exists(reset.resetKey(token)),1);
  });
  for(const password of [null,{},[],42,'short1!','abcdefgh1','a1!'+ 'a'.repeat(70),'a1!xx'+'é'.repeat(34)]) for(const flow of ['reset','change','register']) await t.test(`${flow} shares rejection policy for ${JSON.stringify(password).slice(0,25)}`,async()=>{
    const h=await fixture(),token=await h.issue(),before=updates.length;
    const result=flow==='reset'?await h.redeem(token,password):flow==='change'?await h.change({newPassword:password}):await h.call('/api/register',{emailText:`${randomUUID()}@example.test`,password,recaptchaToken:'register'});
    assert.equal(result.status,400);assert.equal(updates.length,before);assert.equal(await redis.exists(reset.resetKey(token)),1);
  });
  for(const flow of ['reset','change','register']) await t.test(`${flow} accepts exact 72 UTF-8 byte boundary with preserved whitespace`,async()=>{
    const h=await fixture(),password=' a1!'+'é'.repeat(33)+'x ';
    assert.equal(Buffer.byteLength(password),72);
    let row;
    if(flow==='reset'){assert.equal((await h.redeem(await h.issue(),password)).status,200);row=await h.row();}
    if(flow==='change'){assert.equal((await h.change({newPassword:password})).status,200);row=await h.row();}
    if(flow==='register'){const email=`${randomUUID()}@example.test`;const issued=await h.call('/api/register',{emailText:email,password,recaptchaToken:'register'});assert.equal(issued.status,202);assert.equal(await db.user.findUnique({where:{email}}),null);const cookie=issued.cookies.find(c=>c.startsWith('registration_session=')).split(';')[0];assert.equal((await h.call('/api/register/verify',{emailText:email,code:emails.at(-1).code,recaptchaToken:'register'},cookie)).status,200);row=await db.user.findUnique({where:{email}});}
    assert.equal(await bcrypt.compare(password,row.passwordHash),true);assert.equal(await bcrypt.compare(password.trim(),row.passwordHash),false);
  });
  await t.test('token consumed then MySQL transaction rolls back: password unchanged and authority never restored',async()=>{
    const h=await fixture(),token=await h.issue();
    updateHook=args=>db.$transaction(async tx=>{await tx.user.updateMany(args);throw new Error('synthetic-rollback');});
    assert.equal((await h.redeem(token)).status,503);
    assert.equal((await h.row()).passwordHash,h.user.passwordHash);assert.equal(await redis.exists(reset.resetKey(token)),0);
    updateHook=null;assert.equal((await h.redeem(token)).status,400);assert.ok(await guard.getUserFromToken({cookies:{token:h.tokens[0]}}));
  });
  for(const failure of ['before','ack']) for(const flow of ['reset','change']) await t.test(`${flow} committed credential rejects old sessions despite Redis revocation ${failure} failure`,async()=>{
    const h=await fixture(),token=await h.issue();cleanupFailure=failure;
    assert.equal((await (flow==='reset'?h.redeem(token):h.change())).status,200);cleanupFailure=null;
    assert.notEqual((await h.row()).passwordHash,h.user.passwordHash);await assertRevoked(h);
  });
  for(const flow of ['reset','change']) await t.test(`${flow}: committed MySQL write with lost acknowledgment denies old sessions even before Redis cleanup`,async()=>{
    const h=await fixture(),token=await h.issue();
    updateHook=async args=>{await db.user.updateMany(args);throw new Error('synthetic-uncertain-db-result');};
    assert.equal((await (flow==='reset'?h.redeem(token):h.change())).status,503);
    assert.notEqual((await h.row()).passwordHash,h.user.passwordHash);
    assert.equal(await auth.getUserEpoch(h.user.id,redis),h.epoch); // Cleanup was never reached.
    await assertRevoked(h);updateHook=null;
    if(flow==='reset')assert.equal((await h.redeem(token)).status,400);
  });
  for(const currentPassword of [null,{},[],42,'a'.repeat(73),'é'.repeat(37)]) await t.test('change rejects unsupported current-password bytes/types without update or revocation',async()=>{
    const h=await fixture(),before=updates.length;
    assert.equal((await h.change({currentPassword})).status,400);
    assert.equal(updates.length,before);assert.equal(await auth.getUserEpoch(h.user.id,redis),h.epoch);
  });
  await t.test('incorrect current password and same password neither write nor revoke',async()=>{
    const h=await fixture(),before=updates.length;
    assert.equal((await h.change({currentPassword:'wrong-password1!'})).status,401);
    assert.equal((await h.change({newPassword:h.password})).status,400);assert.equal(updates.length,before);
    assert.ok(await guard.getUserFromToken({cookies:{token:h.tokens[0]}}));assert.equal(await auth.getUserEpoch(h.user.id,redis),h.epoch);
  });
  await t.test('change uses authenticated User.id and ignores body authorization identity',async()=>{
    const h=await fixture();
    assert.equal((await h.change({userId:h.user.id+1,email:'attacker@example.test'})).status,200);await assertRevoked(h);
  });
  await t.test('change database failure reports failure without revocation',async()=>{
    const h=await fixture();updateHook=()=>{throw new Error('synthetic-db-failure');};
    assert.equal((await h.change()).status,503);assert.equal((await h.row()).passwordHash,h.user.passwordHash);
    assert.equal(await auth.getUserEpoch(h.user.id,redis),h.epoch);
  });
  for(const kind of ['anonymous','revoked','expired','inactive','deleted','role']) await t.test(`auth me/status and change use current ${kind} state`,async()=>{
    const h=await fixture();let token=h.tokens[0];
    if(kind==='anonymous')token='';
    if(kind==='revoked')await auth.deleteAuthSession(token,redis);
    if(kind==='expired'){const d=jwt.decode(token);token=jwt.sign({sid:d.sid},process.env.JWT_SECRET,{subject:d.sub,expiresIn:-1});}
    if(kind==='inactive')await db.user.update({where:{id:h.user.id},data:{isActive:false}});
    if(kind==='deleted')await db.user.delete({where:{id:h.user.id}});
    if(kind==='role')await db.user.update({where:{id:h.user.id},data:{isAdmin:true,email:`${randomUUID()}@example.test`}});
    const me=await h.call('/api/auth/me',undefined,`token=${token}`),status=await h.call('/api/auth/status',undefined,`token=${token}`);
    assert.equal(me.status,kind==='role'?200:401);assert.deepEqual(me.body,status.body);
    assert.match(me.headers.get('cache-control'),/private.*no-store/);assert.match(status.headers.get('cache-control'),/private.*no-store/);
    if(kind==='role'){assert.equal(me.body.user.isAdmin,true);assert.deepEqual(Object.keys(me.body.user).sort(),['email','id','isAdmin']);}
    else assert.equal((await h.call('/api/change-password',{currentPassword:h.password,newPassword:'replacement-password2!',recaptchaToken:'change_password'},`token=${token}`)).status,401);
  });
  await t.test('change rate limiter is mounted and independent account bucket limits attempts',async()=>{
    const h=await fixture();for(let i=0;i<5;i++)assert.equal((await h.change({currentPassword:'wrong-password1!'})).status,401);
    assert.equal((await h.change()).status,429);
  });
  await t.test('forgot-password independent account and IP rate limits are active',async()=>{
    const h=await fixture();
    for(let i=0;i<5;i++)assert.equal((await h.call('/api/auth/forgot-password',{email:h.user.email,recaptchaToken:'forgot_password'})).status,200);
    const limited=await h.call('/api/auth/forgot-password',{email:h.user.email,recaptchaToken:'forgot_password'});
    assert.equal(limited.status,429);assert.match(limited.headers.get('cache-control'),/private.*no-store/);
    const other=await fixture();
    for(let i=0;i<10;i++)assert.equal((await other.call('/api/auth/forgot-password',{email:`${randomUUID()}@example.test`,recaptchaToken:'forgot_password'})).status,200);
    assert.equal((await other.call('/api/auth/forgot-password',{email:`${randomUUID()}@example.test`,recaptchaToken:'forgot_password'})).status,429);
  });
  await t.test('legacy sessions without credential binding fail closed',async()=>{
    const h=await fixture(),token=h.tokens[0],key=`auth:session:${jwt.decode(token).sid}`;
    const stored=JSON.parse(await redis.get(key));delete stored.credential;
    await redis.set(key,JSON.stringify(stored),{KEEPTTL:true});
    assert.equal((await h.call('/api/auth/me',undefined,`token=${token}`)).status,401);
  });
  await t.test('login rejects over-limit input before bcrypt, reCAPTCHA, or account lockout updates',async()=>{
    const h=await fixture(),before=actions.length;
    const result=await h.call('/api/auth/login',{email:h.user.email,password:'a'.repeat(73),recaptchaToken:'login'});
    assert.equal(result.status,400);assert.equal(actions.length,before);assert.equal((await h.row()).failedLoginAttempts,0);
  });
  await t.test('read-only OTP status survives reload, exposes no secrets, and never sends or resets cooldown',async()=>{
    const h=await fixture(),sid=await otp.createOtpSession(redis,h.user,h.epoch,h.request),cookie=`otp_session=${sid}`;
    h.request.cookies.otp_session=sid;
    const before=emails.length;
    for(let i=0;i<2;i++){const r=await h.call('/api/otp/status',undefined,cookie);assert.equal(r.status,200);assert.deepEqual(r.body,{ok:true,codeSent:false,cooldownRemaining:0});}
    assert.equal(emails.length,before);
    const init=await h.call('/api/otp/init',{},cookie);
    assert.equal((await h.call('/api/otp/send',{nonce:init.body.nonce,recaptchaToken:'otp'},cookie)).status,200);
    const ttl=await redis.pTTL(`otpSession:${sid}`);
    const reload=await h.call('/api/otp/status',undefined,cookie);assert.equal(reload.body.codeSent,true);assert.ok(reload.body.cooldownRemaining>0);
    assert.deepEqual(Object.keys(reload.body).sort(),['codeSent','cooldownRemaining','ok']);assert.ok(await redis.pTTL(`otpSession:${sid}`)<=ttl);
    const again=await h.call('/api/otp/init',{},cookie);assert.equal((await h.call('/api/otp/send',{nonce:again.body.nonce,recaptchaToken:'otp'},cookie)).status,429);assert.equal(emails.length,before+1);
    const verified=await h.call('/api/auth/verify-otp',{code:emails.at(-1).code,recaptchaToken:'otp'},cookie);assert.equal(verified.status,200);
    assert.equal((await h.call('/api/otp/status',undefined,cookie)).status,401);
    assert.equal((await h.call('/api/otp/status')).status,401);
    const expired=await otp.createOtpSession(redis,h.user,h.epoch,h.request);await redis.pExpire(`otpSession:${expired}`,0);
    assert.equal((await h.call('/api/otp/status',undefined,`otp_session=${expired}`)).status,401);
  });
  await t.test('old credential login paused after bcrypt cannot survive a committed reset with Redis cleanup failure',async()=>{
    const h=await fixture(),entered=gate(),resume=gate();
    loginHook=async()=>{entered.release();await resume.promise;};
    const login=h.call('/api/auth/login',{email:h.user.email,password:h.password,recaptchaToken:'login'});
    await entered.promise;cleanupFailure='before';assert.equal((await h.redeem(await h.issue())).status,200);cleanupFailure=null;resume.release();
    const result=await login;assert.equal(result.status,401);
    assert.equal(result.cookies.length,0);await assertRevoked(h);
  });
  await t.test('session minted after password commit from an old fingerprint is still denied by live guard',async()=>{
    const h=await fixture();cleanupFailure='before';assert.equal((await h.change()).status,200);cleanupFailure=null;
    const oldToken=await auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash));
    assert.equal(await guard.getUserFromToken({cookies:{token:oldToken}}),null);
  });
  await t.test('concurrent different reset links cannot overwrite a newer credential via stale authority',async()=>{
    const h=await fixture(),a=await h.issue(),b=await h.issue(),start=barrier(2),before=updates.length;
    updateHook=async args=>{await start();return db.user.updateMany(args);};
    const results=await Promise.all([h.redeem(a),h.redeem(b,'another-password3!')]);
    assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.filter(r=>r.status===409).length,1);assert.equal(updates.length,before+2);
  });
});
