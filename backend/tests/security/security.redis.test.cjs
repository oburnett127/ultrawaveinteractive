const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes,randomInt}=require('node:crypto');
const {createClient}=require('redis');
const jwt=require('jsonwebtoken');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {createRequire}=require('node:module');
const express=require('express');
const otp=require('../../utils/otpSessions.cjs');
const auth=require('../../lib/authSession.cjs');
const {credentialFingerprint}=require('../../lib/credential.cjs');
const {generateOtp}=require('../../lib/otp.cjs');
const {makeRateLimit}=require('../../middleware/securityRateLimit.cjs');
const {slidingWindowLimit}=require('../../lib/slidingLimiter.cjs');
const socket=process.env.SECURITY_TEST_REDIS_SOCKET;
if(!socket) test('security concurrency requires explicit disposable Redis socket',{skip:true},()=>{});
else {
 assert.equal(socket,'/tmp/commit3-security/redis.sock');
 const redis=createClient({socket:{path:socket,reconnectStrategy:false},disableOfflineQueue:true});
 redis.on('error',()=>{});
 test.before(async()=>{await redis.connect();process.env.JWT_SECRET='synthetic-security-test-secret';});
 test.after(()=>redis.close());
 const randomIp=()=>`2001:db8:${randomBytes(12).toString('hex').match(/.{4}/g).join(':')}`;
 const req=()=>({cookies:{},headers:{'user-agent':'synthetic'},ip:randomIp()});
 const tracked=[];
 let sequence=randomInt(100000,1000000000);
 // Keep evidence through every assertion. Only this isolated instance is used;
 // no flushing or key deletion is needed for cross-test isolation.
 async function fixture(){
  const user={passwordHash:"synthetic-test-hash",id:sequence++,email:`${randomUUID()}@example.test`,isActive:true,isAdmin:false};tracked.push(user);
  const request=req();
  const epoch=await auth.getUserEpoch(user.id,redis);
  const sid=await otp.createOtpSession(redis,user,epoch,request);request.cookies.otp_session=sid;
  const nonce=await otp.issueNonce(redis,sid,request);
  const sent=await otp.prepareSend(redis,sid,nonce,request);
  return {user,request,epoch,sid,nonce,code:sent.code,key:`otpSession:${sid}`};
 }
 async function patch(h,data){const s=JSON.parse(await redis.get(h.key));await redis.set(h.key,JSON.stringify({...s,...data}),{KEEPTTL:true});}
 const row=h=>redis.get(h.key).then(JSON.parse);
 function barrier(n){let release;const promise=new Promise(r=>release=r);let count=0;return async()=>{if(++count===n)release();await promise;};}
 function load(file,dependencies){
  const full=path.resolve(__dirname,'../..',file),module={exports:{}};
  const local=createRequire(full);
  vm.runInNewContext(fs.readFileSync(full,'utf8'),{module,exports:module.exports,require:name=>name in dependencies?dependencies[name]:local(name),process,Buffer,AbortSignal,URLSearchParams,console,setTimeout,clearTimeout});
  return module.exports;
 }
 function response(){return {statusCode:200,headers:{},cookies:[],status(n){this.statusCode=n;return this;},setHeader(k,v){this.headers[k]=v;},json(body){this.body=body;return this;},cookie(...v){this.cookies.push(v);},clearCookie(){}};}
 function handler(file,deps){let run;load(file,{express:{Router:()=>({post(_path,fn){run=fn;}})},...deps});return run;}
 const guard=()=>load('guards/requireOtpVerified.cjs',{
  '../lib/prisma.cjs':{user:{findUnique:async({where})=>tracked.find(u=>u.id===where.id)||null}},
  '../lib/authSession.cjs':{getAuthSession:token=>auth.getAuthSession(token,redis)},
 });
 test('secure OTP has six digits in intended range',()=>{for(let i=0;i<30;i++)assert.match(generateOtp(),/^[1-9]\d{5}$/);});
 test('twenty simultaneous wrong guesses saturate five attempts and remain locked',async()=>{
  const h=await fixture(); const wrong=h.code==='100000'?'100001':'100000';
  const start=barrier(20);
  const results=await Promise.allSettled(Array.from({length:20},async()=>{await start();return otp.consumeOtp(redis,h.sid,wrong,h.request);}));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,0);assert.equal((await row(h)).attempts,5);
  await assert.rejects(otp.consumeOtp(redis,h.sid,h.code,h.request),{status:429});
  await assert.rejects(otp.issueNonce(redis,h.sid,h.request),{status:429});
 });
 test('all wrong guesses below maximum are counted without lost updates',async()=>{
  const h=await fixture(),wrong=h.code==='100000'?'100001':'100000';
  await Promise.allSettled(Array.from({length:4},()=>otp.consumeOtp(redis,h.sid,wrong,h.request)));
  assert.equal((await row(h)).attempts,4);
 });
 test('simultaneous correct OTPs have exactly one winner and consumed state cannot return',async()=>{
  const h=await fixture(),start=barrier(2);
  const results=await Promise.allSettled([1,2].map(async()=>{await start();return otp.consumeOtp(redis,h.sid,h.code,h.request);}));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(await redis.exists(h.key),0);
  await assert.rejects(otp.prepareSend(redis,h.sid,h.nonce,h.request));assert.equal(await redis.exists(h.key),0);
 });
 test('concurrent nonce use permits one send; overlapping nonces respect cooldown',async()=>{
  const h=await fixture();await patch(h,{lastSentAt:1});
  const nonce=await otp.issueNonce(redis,h.sid,h.request);
  const sends=await Promise.allSettled([1,2].map(()=>otp.prepareSend(redis,h.sid,nonce,h.request)));
  assert.equal(sends.filter(r=>r.status==='fulfilled').length,1);
  await assert.rejects(otp.prepareSend(redis,h.sid,nonce,h.request));
  const another=await otp.issueNonce(redis,h.sid,h.request);
  await assert.rejects(otp.prepareSend(redis,h.sid,another,h.request),{status:429});
  assert.equal((await row(h)).nonce,'');
 });
 test('resend preserves original lifetime and attempts, and invalidates previous code',async()=>{
  const h=await fixture();const before=await row(h),ttl=await redis.pTTL(h.key);
  await patch(h,{lastSentAt:1,attempts:3});
  const nonce=await otp.issueNonce(redis,h.sid,h.request);await otp.prepareSend(redis,h.sid,nonce,h.request);
  const after=await row(h);assert.equal(after.expiresAt,before.expiresAt);assert.equal(after.attempts,3);
  assert.ok(await redis.pTTL(h.key)<=ttl);assert.notEqual(after.codeHash,before.codeHash);
 });
 test('stale bcrypt result after resend cannot consume the new code',async()=>{
  const h=await fixture();let release,entered;const wait=new Promise(r=>release=r),paused=new Promise(r=>entered=r);
  const proxy=new Proxy(redis,{get(t,p){if(p!=='eval')return typeof t[p]==='function'?t[p].bind(t):t[p];return async(script,args)=>{
   if(args.arguments[0]==='verify'){entered();await wait;}return t.eval(script,args);
  };}});
  const work=otp.consumeOtp(proxy,h.sid,h.code,h.request);const rejected=assert.rejects(work);
  await paused;await patch(h,{lastSentAt:1});const nonce=await otp.issueNonce(redis,h.sid,h.request);
  await otp.prepareSend(redis,h.sid,nonce,h.request);release();await rejected;assert.equal(await redis.exists(h.key),1);
 });
 for(const kind of ['absolute','code','Redis TTL','malformed JSON','malformed fields','fingerprint'])test(`OTP rejects ${kind}`,async()=>{
  const h=await fixture();
  if(kind==='absolute')await patch(h,{createdAt:1,expiresAt:600001});
  if(kind==='code')await patch(h,{codeExpiresAt:1});
  if(kind==='Redis TTL'){await redis.pExpire(h.key,10);await new Promise(r=>setTimeout(r,25));}
  if(kind==='malformed JSON')await redis.set(h.key,'not-json',{EX:600});
  if(kind==='malformed fields')await patch(h,{attempts:'0'});
  if(kind==='fingerprint')h.request.ip='192.0.2.1';
  await assert.rejects(otp.consumeOtp(redis,h.sid,h.code,h.request));
 });
 test('OTP primitive inputs reject arrays/objects/null and malformed identifiers',async()=>{
  const h=await fixture();
  for(const value of [null,{},[],123,'../../key']){
   await assert.rejects(otp.issueNonce(redis,value,h.request));
   await assert.rejects(otp.consumeOtp(redis,h.sid,value,h.request));
   await assert.rejects(otp.prepareSend(redis,h.sid,value,h.request));
  }
 });
 test('security store exceptions never authorize OTP or sessions',async()=>{
  const h=await fixture(),broken={eval:async()=>{throw new Error('store down');}};
  await assert.rejects(otp.consumeOtp(broken,h.sid,h.code,h.request));
  const token=await auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash));
  await assert.rejects(auth.getAuthSession(token,broken));
 });
 test('atomic rate limiter admits exactly five of twenty-five concurrent requests',async()=>{
  const buckets=[{key:`test:limit:${randomUUID()}`,limit:5,windowSeconds:300}];
  const results=await Promise.all(Array.from({length:25},()=>slidingWindowLimit({redis,buckets})));
  assert.equal(results.filter(r=>r.allowed).length,5);assert.equal(await redis.zCard(buckets[0].key),5);
  assert.ok(results.filter(r=>!r.allowed).every(r=>r.retryAfter>0&&r.retryAfter<=300));
 });
 async function limit(name,requests,amount=5){
  const middleware=makeRateLimit({name,limit:amount,windowSeconds:300,redisProvider:async()=>redis});
  return Promise.all(requests.map(async request=>{const res=response();let admitted=false;await middleware(request,res,()=>admitted=true);return {admitted,res};}));
 }
 test('rotating emails cannot bypass independent login IP bucket',async()=>{
  const ip=randomIp();
  const results=await limit('login',Array.from({length:25},()=>({...req(),ip,body:{email:`${randomUUID()}@example.test`}})));
  assert.equal(results.filter(r=>r.admitted).length,5);assert.ok(results.filter(r=>!r.admitted).every(r=>r.res.statusCode===429&&r.res.headers['Retry-After']));
 });
 test('rotating IPs cannot bypass independent normalized recipient bucket',async()=>{
  const address=`${randomUUID()}@example.test`;
  const results=await limit('login',Array.from({length:25},(_,i)=>({...req(),ip:randomIp(),body:{email:i%2?address.toUpperCase():` ${address} `}})));
  assert.equal(results.filter(r=>r.admitted).length,5);
 });
 test('OTP limiter uses trusted ceremony and recipient, never submitted email',async()=>{
  const h=await fixture();
  const requests=Array.from({length:10},()=>({...h.request,body:{email:`${randomUUID()}@example.test`}}));
  const results=await limit('otpVerify',requests,3);assert.equal(results.filter(r=>r.admitted).length,3);
 });
 test('malformed rate keys return 400 instead of bypassing enforcement',async()=>{
  for(const value of [null,{},[],42]){
   const [result]=await limit('login',[{...req(),body:{email:value}}]);assert.equal(result.admitted,false);assert.equal(result.res.statusCode,400);
  }
 });
 test('security limiter Redis failures return 503 without next',async()=>{
  const middleware=makeRateLimit({name:'login',limit:5,windowSeconds:300,redisProvider:async()=>{throw new Error('private');}});
  const res=response();let next=false;await middleware({...req(),body:{email:'x@example.test'}},res,()=>next=true);
  assert.equal(next,false);assert.equal(res.statusCode,503);assert.doesNotMatch(JSON.stringify(res.body),/private/);
 });
 test('limiter identities use Commit 1 trust boundary despite spoofed CF/XFF',async()=>{
  const app=express();app.set('trust proxy',false);const ip=randomIp();
  const requests=Array.from({length:10},(_,i)=>{const request=Object.create(app.request);request.socket={remoteAddress:ip};request.headers={'cf-connecting-ip':`spoof-${i}`,'x-forwarded-for':`spoof-${i}`};request.body={email:`${randomUUID()}@example.test`};request.cookies={};return request;});
  assert.equal((await limit('login',requests,2)).filter(r=>r.admitted).length,2);
 });
 test('session TTL is bounded and immutable ID is authoritative',async()=>{
  const h=await fixture(),token=await auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash));
  const decoded=jwt.decode(token);assert.equal(decoded.sub,String(h.user.id));assert.equal(decoded.email,undefined);
  assert.equal(decoded.exp-decoded.iat,604800);
  assert.ok(await redis.ttl(`auth:session:${decoded.sid}`)<=604800);
  h.user.email='changed@example.test';const user=await guard().getUserFromToken({cookies:{token}});assert.equal(user.id,h.user.id);assert.equal(user.email,'changed@example.test');
 });
 for(const kind of ['anonymous','missing session','expired session','inactive','deleted','recreated account','old email JWT','malformed session'])test(`auth rejects ${kind}`,async()=>{
  const h=await fixture();let token=await auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash));const decoded=jwt.decode(token);
  if(kind==='anonymous')token=undefined;
  if(kind==='missing session')await redis.del(`auth:session:${decoded.sid}`);
  if(kind==='expired session'){await redis.pExpire(`auth:session:${decoded.sid}`,10);await new Promise(r=>setTimeout(r,25));}
  if(kind==='inactive')h.user.isActive=false;
  if(kind==='deleted'||kind==='recreated account'){const oldEmail=h.user.email;tracked.splice(tracked.indexOf(h.user),1);if(kind==='recreated account')tracked.push({id:h.user.id+1000000,email:oldEmail,isActive:true});}
  if(kind==='old email JWT')token=jwt.sign({email:h.user.email,id:h.user.id},process.env.JWT_SECRET,{expiresIn:'7d'});
  if(kind==='malformed session')await redis.set(`auth:session:${decoded.sid}`,'bad',{EX:60});
  const res=response();let next=false;await guard().requireAuth({cookies:{token}},res,()=>next=true);assert.equal(next,false);assert.equal(res.statusCode,401);
 });
 test('actual logout revokes copied token and clears cookies only after store success',async()=>{
  const h=await fixture(),token=await auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash));
  const run=handler('routes/authLogout.route.cjs',{'../lib/redis.cjs':{getRedis:async()=>redis}});
  const res=response();await run({cookies:{token}},res);assert.equal(res.body.success,true);assert.equal(await auth.getAuthSession(token,redis),null);
 });
 test('revoke-all invalidates sessions and prevents old ceremonies issuing sessions',async()=>{
  const h=await fixture(),tokens=await Promise.all([1,2].map(()=>auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash))));
  await auth.revokeUserSessions(h.user.id,redis);
  for(const token of tokens)assert.equal(await auth.getAuthSession(token,redis),null);
  await assert.rejects(auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash)),{status:401});
  const epoch=await auth.getUserEpoch(h.user.id,redis);assert.notEqual(epoch,h.epoch);
  assert.ok(await auth.getAuthSession(await auth.saveAuthSession(h.user.id,epoch,redis,credentialFingerprint(h.user.passwordHash)),redis));
 });
 function verifyRoute(h,save=auth.saveAuthSession){return handler('routes/authVerifyOtp.route.cjs',{
  '../lib/redis.cjs':{getRedis:async()=>redis},'../lib/prisma.cjs':{user:{findUnique:async()=>h.user}},
  '../lib/verifyRecaptchaToken.cjs':async()=>({success:true}),'../lib/authSession.cjs':{saveAuthSession:save},
 });}
 test('actual OTP verification route issues exactly one session/cookie under concurrency',async()=>{
  const h=await fixture();let issued=0;const run=verifyRoute(h,async(...args)=>{issued++;return auth.saveAuthSession(...args);});
  const responses=[response(),response()];await Promise.all(responses.map(res=>run({...h.request,body:{code:h.code,recaptchaToken:'synthetic'}},res)));
  assert.equal(issued,1);assert.equal(responses.filter(r=>r.body.authenticated).length,1);assert.equal(responses.flatMap(r=>r.cookies).filter(c=>c[0]==='token').length,1);
  assert.equal(await redis.exists(h.key),0);
 });
 test('session creation failure after OTP consumption cannot mint a session on retry',async()=>{
  const h=await fixture();let attempts=0;const run=verifyRoute(h,async()=>{attempts++;throw new Error('synthetic store failure');});
  const res=response();await run({...h.request,body:{code:h.code}},res);assert.equal(res.statusCode,503);assert.equal(res.cookies.length,0);assert.equal(await redis.exists(h.key),0);
  await run({...h.request,body:{code:h.code}},response());assert.equal(attempts,1);
 });
 test('authentication middleware store failure returns 503',async()=>{
  const middleware=load('guards/requireOtpVerified.cjs',{'../lib/authSession.cjs':{getAuthSession:async()=>{throw new Error('private');}},'../lib/prisma.cjs':{}}).requireAuth;
  const res=response();let next=false;await middleware({cookies:{token:'synthetic'}},res,()=>next=true);assert.equal(next,false);assert.equal(res.statusCode,503);
 });
 test('a send paused before its atomic write cannot restore a consumed ceremony',async()=>{
  const h=await fixture();await patch(h,{lastSentAt:1});const nonce=await otp.issueNonce(redis,h.sid,h.request);
  let entered,resume;const paused=new Promise(r=>entered=r),wait=new Promise(r=>resume=r);
  const proxy=new Proxy(redis,{get(t,p){if(p!=='eval')return typeof t[p]==='function'?t[p].bind(t):t[p];return async(script,args)=>{
   if(args.arguments[0]==='send'){entered();await wait;}return t.eval(script,args);
  };}});
  const sending=otp.prepareSend(proxy,h.sid,nonce,h.request);const rejected=assert.rejects(sending);
  await paused;await otp.consumeOtp(redis,h.sid,h.code,h.request);resume();await rejected;assert.equal(await redis.exists(h.key),0);
 });
 test('actual send route allows one email, and uncertain delivery retains cooldown',async()=>{
  const h=await fixture();await patch(h,{lastSentAt:1});const nonce=await otp.issueNonce(redis,h.sid,h.request);let sends=0;
  const run=handler('routes/otpSend.route.cjs',{'../lib/redis.cjs':{getRedis:async()=>redis},'../lib/verifyRecaptchaToken.cjs':async()=>({success:true}),
   '../lib/sendOtpEmail.cjs':{sendOtpEmail:async(to,code)=>{sends++;assert.equal(to,h.user.email);assert.match(code,/^[1-9]\d{5}$/);return {error:{message:'private'}};}},
  });
  const responses=[response(),response()];await Promise.all(responses.map(res=>run({...h.request,body:{nonce,recaptchaToken:'synthetic'}},res)));
  assert.equal(sends,1);assert.equal(responses.filter(r=>r.statusCode===503).length,1);
  const nextNonce=await otp.issueNonce(redis,h.sid,h.request);const res=response();await run({...h.request,body:{nonce:nextNonce,recaptchaToken:'synthetic'}},res);
  assert.equal(res.statusCode,429);assert.ok(Number(res.headers['Retry-After'])>0);assert.equal(sends,1);
 });
 test('recipient bucket spans distinct password-authenticated ceremonies and IPs',async()=>{
  const h=await fixture();const requests=[];
  for(let i=0;i<8;i++){const request=req();const sid=await otp.createOtpSession(redis,h.user,h.epoch,request);request.cookies.otp_session=sid;requests.push(request);}
  const results=await limit('otpSend',requests,3);assert.equal(results.filter(r=>r.admitted).length,3);
 });
 test('valid session passes actual authorization guard with current database role',async()=>{
  const h=await fixture(),token=await auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash));h.user.isAdmin=true;
  const request={cookies:{token}},res=response();let next=false;await guard().requireAuth(request,res,()=>next=true);
  assert.equal(next,true);assert.equal(request.auth.userId,h.user.id);assert.equal(request.auth.isAdmin,true);
 });
 test('expired JWT is rejected even while its Redis session still exists',async()=>{
  const h=await fixture(),token=await auth.saveAuthSession(h.user.id,h.epoch,redis,credentialFingerprint(h.user.passwordHash)),decoded=jwt.decode(token);
  const expired=jwt.sign({sid:decoded.sid},process.env.JWT_SECRET,{subject:decoded.sub,expiresIn:-1});
  assert.equal(await auth.getAuthSession(expired,redis),null);assert.equal(await redis.exists(`auth:session:${decoded.sid}`),1);
 });
 test('lost session creation acknowledgment never returns cookie or creates a second session',async()=>{
  const h=await fixture();let issued=0,stored;
  const run=verifyRoute(h,async(...args)=>{issued++;stored=await auth.saveAuthSession(...args);throw new Error('lost acknowledgement');});
  const res=response();await run({...h.request,body:{code:h.code}},res);assert.equal(res.statusCode,503);assert.equal(res.cookies.length,0);
  await run({...h.request,body:{code:h.code}},response());assert.equal(issued,1);assert.ok(await auth.getAuthSession(stored,redis));
 });
 test('logout store failure does not falsely report revocation success',async()=>{
  const run=handler('routes/authLogout.route.cjs',{'../lib/redis.cjs':{getRedis:async()=>{throw new Error('store down');}}});
  const res=response();await run({cookies:{token:'copied'}},res);assert.equal(res.statusCode,503);assert.notEqual(res.body.success,true);
 });
 for(const data of [{email:[]},{codeHash:'malformed'},{nonce:[]},{createdAt:null},{version:1},{epoch:null},{credential:null},{credential:'bad'}])test(`malformed OTP state rejects all operations: ${JSON.stringify(data)}`,async()=>{
  const h=await fixture();await patch(h,data);
  await assert.rejects(otp.issueNonce(redis,h.sid,h.request));await assert.rejects(otp.prepareSend(redis,h.sid,h.nonce,h.request));await assert.rejects(otp.consumeOtp(redis,h.sid,h.code,h.request));
 });

}
