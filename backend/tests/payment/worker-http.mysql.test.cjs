const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const express = require('express');
const cookieParser = require('cookie-parser');
const { makePaymentIntegrity } = require('../../lib/paymentIntegrity.cjs');
const { makeBrowserSecurity } = require('../../lib/browserSecurity.cjs');
const url = process.env.PAYMENT_TEST_DATABASE_URL;
function load(file, deps, extra = {}) {
  const filename = path.resolve(__dirname, '../..', file), local = createRequire(filename), module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { module, process, Buffer, global: {}, require: name => Object.hasOwn(deps,name) ? deps[name] : local(name), ...extra });
  return module.exports;
}
if (!url) test('worker HTTP lifecycle requires disposable MySQL', {skip:true}, () => {});
else test('production worker discovers durable payment work independently of HTTP polling', {timeout:60000}, async t => {
  const parsed = new URL(url);
  assert.equal(parsed.hostname,'localhost'); assert.equal(parsed.pathname,'/payment_integrity_test');
  assert.equal(parsed.searchParams.get('socket'),'/tmp/commit4-mysql/mysql.sock');
  // A fresh migrated schema prevents the worker from processing other suites'
  // intentionally unresolved jobs. No model query or discovery filter is mocked.
  const database = 'payment_worker_test_' + randomUUID().replaceAll('-','');
  const admin = new PrismaClient({datasourceUrl:url});
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  parsed.pathname = '/' + database;
  let db;
  t.after(async () => { if(db) await db.$disconnect(); await admin.$executeRawUnsafe(`DROP DATABASE ${database}`); await admin.$disconnect(); });
  const migrated = spawnSync(process.execPath,[path.resolve(__dirname,'../../scripts/migrate-deploy.cjs')],{
    cwd:path.resolve(__dirname,'../..'),env:{...process.env,NODE_ENV:'production',DATABASE_URL:parsed.href},encoding:'utf8',timeout:30000,
  });
  assert.equal(migrated.status,0,migrated.stderr);
  db = new PrismaClient({datasourceUrl:parsed.href});
  process.env.PAYMENT_DATA_KEY='ab'.repeat(32);
  for (const restart of [false,true]) await t.test(restart ? 'fresh worker recovers expired PROCESSING lease after restart' : 'startup worker reconciles lost Square acknowledgement without a browser', async t => {
    const user=await db.user.create({data:{email:randomUUID()+'@example.test',passwordHash:'synthetic'}});
    let now=new Date(Date.now()+1000), loseResponse=true;
    const requests=[], remoteByKey=new Map(); let ticks=0;
    const square={payments:{
      async create(request) {
        requests.push(request);
        if(!remoteByKey.has(request.idempotencyKey)) remoteByKey.set(request.idempotencyKey,{
          id:'sq-'+randomUUID(),referenceId:request.referenceId,status:'COMPLETED',amountMoney:request.amountMoney,updatedAt:now.toISOString(),
        });
        if(loseResponse){loseResponse=false;throw Error('synthetic lost acknowledgement after provider charge');}
        return {payment:remoteByKey.get(request.idempotencyKey)};
      },
      async get(){throw Error('No payment ID should be known until stable-key replay succeeds');},
    }};
    function runtime(client) {
      let scheduled, pending=Promise.resolve(), cleared=false;
      const runtime=load('lib/paymentRuntime.cjs',{
        square:{SquareClient:class {constructor(){return square;}}},
        './prisma.cjs':client,
        './sendReceiptEmail.cjs':{sendReceiptEmail:async()=>({data:{id:'synthetic-receipt'}})},
        './providerFetch.cjs':{providerFetch:()=>()=>{throw Error('Network forbidden');}},
        './squareWebhookLog.cjs':{logSquareWebhook(){}},
        './paymentIntegrity.cjs':{makePaymentIntegrity:options=>makePaymentIntegrity({...options,now:()=>now,log(){}})},
        './operations.cjs':{trackOperation:fn=>{const result=fn();pending=Promise.resolve(result);return result;}},
      },{setInterval(fn,ms){assert.equal(ms,15000);scheduled=()=>{ticks++;fn();};return {unref(){}};},clearInterval(){cleared=true;}});
      return {...runtime,async idle(){await pending;await new Promise(r=>setImmediate(r));},runInterval(){assert.equal(cleared,false);scheduled();}};
    }
    const first=runtime(db); let active=first, stop;
    t.after(async()=>{if(stop)await stop();});
    const app=express(); app.use(cookieParser(),makeBrowserSecurity({NODE_ENV:'production',FRONTEND_URL:'https://ultrawaveinteractive.com'}).csrf,express.json());
    // Authentication boundary is synthetic; production ownership queries and all
    // payment routes/service/worker/MySQL operations are real. Cookie auth itself
    // is covered by security/http.redis.test.cjs.
    app.use('/api/payment',load('routes/payment.route.cjs',{
      '../guards/requireOtpVerified.cjs':{requireAuth(req,res,next){if(!req.cookies.token)return res.sendStatus(401);req.auth={userId:req.cookies.token==='owner'?user.id:user.id+1000000};next();}},
      '../lib/verifyRecaptchaToken.cjs':async()=>({success:true}),
      '../lib/paymentRuntime.cjs':{service:new Proxy({}, {get:(_target,key)=>(...args)=>active.service[key](...args)})},
    }));
    const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
    const base=`http://127.0.0.1:${server.address().port}/api/payment`;
    const post=async (path,body)=>{const res=await fetch(base+path,{method:'POST',headers:{Origin:'https://ultrawaveinteractive.com',Cookie:'token=owner','content-type':'application/json'},body:JSON.stringify(body)});assert.equal(res.status,200);return (await res.json()).attempt;};
    const attempt=await post('/attempts',{clientRequestId:randomUUID(),amount:'5.00'});
    assert.equal(attempt.state,'READY');
    assert.equal((await post(`/attempts/${attempt.id}/submit`,{sourceId:'cnon:synthetic',recaptchaToken:'synthetic'})).state,'UNKNOWN');
    assert.equal(remoteByKey.size,1);assert.equal(requests.length,1);
    const row=()=>db.paymentAttempt.findUnique({where:{id:attempt.id}});
    const before=await row();
    const get=async(cookie='owner')=>fetch(base+`/attempts/${attempt.id}`,{headers:{Cookie:'token='+cookie}});
    assert.equal((await get('foreign')).status,404);
    assert.equal((await (await get()).json()).attempt.state,'UNKNOWN');
    assert.deepEqual(await row(),before);assert.equal(requests.length,1);
    // No HTTP request occurs during worker discovery/reconciliation below.
    if(restart){
      await db.paymentAttempt.update({where:{id:attempt.id},data:{state:'PROCESSING',leaseToken:randomUUID(),leaseUntil:new Date(+now+120000),nextRunAt:now}});
      stop=first.startPaymentWorker();await first.idle();assert.equal(requests.length,1);
      await stop();stop=null;
      const restartedClient=new PrismaClient({datasourceUrl:parsed.href});t.after(()=>restartedClient.$disconnect());
      active=runtime(restartedClient);stop=active.startPaymentWorker();await active.idle();assert.equal(requests.length,1);
      now=new Date(+now+121000);active.runInterval();await active.idle();assert.equal(ticks,1);
    } else {
      now=new Date(+now+31000);stop=first.startPaymentWorker();await first.idle();
    }
    assert.equal((await row()).state,'COMPLETED');assert.equal((await row()).activeUserId,null);
    assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);assert.equal(remoteByKey.size,1);
    assert.equal(await db.payment.count({where:{squarePaymentId:[...remoteByKey.values()][0].id}}),1);
    assert.equal((await (await get()).json()).attempt.state,'COMPLETED');
    assert.equal((await get('foreign')).status,404);
    active.runInterval();await active.idle();assert.equal(requests.length,2);
    await stop();stop=null;
  });
});
