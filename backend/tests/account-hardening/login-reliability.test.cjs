const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createRequire } = require('node:module');
function load(file, deps) {
  const full = path.resolve(__dirname, '../..', file), module = { exports: {} }, local = createRequire(full);
  vm.runInNewContext(fs.readFileSync(full, 'utf8'), { module, require: n => deps[n] || local(n), process, Buffer, Date });
  return module.exports;
}
for (const scenario of ['valid', 'admin', 'wrong', 'inactive', 'locked', 'expired-lock', 'mysql', 'transaction', 'redis', 'session', 'captcha-invalid', 'captcha-unavailable']) test(`login ${scenario}: classified response, counters and authority`, async () => {
  const user = {id:1,email:'synthetic@example.test',passwordHash:'synthetic-hash',isActive:scenario!=='inactive',isAdmin:scenario==='admin',failedLoginAttempts:2,lockoutUntil:scenario==='locked'?new Date(Date.now()+900000):scenario==='expired-lock'?new Date(0):null};
  let failure = scenario, comparisons=0, sessions=0;
  const db = { user:{findUnique:async()=>{if(failure==='mysql')throw Error('private mysql');return {...user};}}, $transaction:async fn=>{
    if(failure==='transaction')throw Error('private transaction');
    return fn({$queryRaw:async parts=>parts.join('').includes('UTC_TIMESTAMP')?[{now:new Date()}]:[{...user}],user:{update:async({data})=>Object.assign(user,data)}});
  }};
  const attempts=load('lib/loginAttempts.cjs',{'./passwords.cjs':{comparePassword:async()=>{comparisons++;return scenario!=='wrong';},DUMMY_PASSWORD_HASH:'dummy'}});
  let handler;
  load('routes/authLogin.route.cjs',{
    express:{Router:()=>({post:(_path,fn)=>{handler=fn;}})},
    '../lib/prisma.cjs':db,'../lib/loginAttempts.cjs':attempts,
    '../lib/verifyRecaptchaToken.cjs':async()=>({success:!failure.startsWith('captcha-'),error:failure==='captcha-unavailable'?'verification-unavailable':'verification-failed'}),
    '../lib/redis.cjs':{getRedis:async()=>{if(failure==='redis')throw Error('private redis');return {isReady:true};}},
    '../lib/authSession.cjs':{getUserEpoch:async()=> 'synthetic-epoch'},
    '../utils/otpSessions.cjs':{createOtpSession:async()=>{if(failure==='session')throw Error('private session');sessions++;return 'synthetic-id';}},
  });
  async function request() {
    const res={statusCode:200,cookies:[],setHeader(){},status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;},cookie(...args){this.cookies.push(args);}};
    await handler({body:{email:user.email,password:'synthetic-password1!',recaptchaToken:'synthetic'}},res);return res;
  }
  const result=await request();
  const success=['valid','admin','expired-lock'].includes(scenario);
  assert.equal(result.statusCode,success?200:['wrong','inactive','locked'].includes(scenario)?401:scenario==='captcha-invalid'?400:503);
  assert.equal(result.cookies.length,success?1:0);
  assert.equal(sessions,success?1:0);
  assert.equal(user.failedLoginAttempts,scenario==='wrong'?3:success||['redis','session'].includes(scenario)?0:2);
  assert.doesNotMatch(JSON.stringify(result.body),/private|synthetic-hash/);
  if(scenario.startsWith('captcha-'))assert.equal(comparisons,0);
  if(['mysql','transaction','redis','session','captcha-invalid','captcha-unavailable'].includes(scenario)){
    failure='recovered';const retry=await request();assert.equal(retry.statusCode,200);assert.equal(retry.cookies.length,1);assert.equal(user.failedLoginAttempts,0);
  }
});
