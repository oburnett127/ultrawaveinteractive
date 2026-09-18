process.env.EMAIL_FROM='sender@example.test';
process.env.SALES_TEAM_EMAIL='sales@example.test';
const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {PrismaClient} = require('@prisma/client');
const {createClient} = require('redis');
const {acceptSalesOperation,acceptContact,acceptDirectLead,deliverNotification} = require('../../lib/captureStore.cjs');
const {issue,authorize} = require('../../lib/salesbotIdentity.cjs');
const {makeBudgetedOpenAI} = require('../../middleware/aiCostLimiter.cjs');
const {reserve,settle} = require('../../lib/aiBudget.cjs');
const {UNITS_PER_CENT,reserveUnits,costUnits} = require('../../lib/aiCost.cjs');
const url=process.env.CAPTURE_TEST_DATABASE_URL,socket=process.env.SECURITY_TEST_REDIS_SOCKET;
if (!url || !socket) test('capture integration requires disposable MySQL and Redis',{skip:true},()=>{});
else {
  const parsed=new URL(url);assert.equal(parsed.protocol,'mysql:');assert.equal(parsed.pathname,'/capture_integrity_test');
  assert.ok(['localhost','127.0.0.1','mysql'].includes(parsed.hostname));
  assert.equal(parsed.searchParams.get('socket'),'/tmp/commit4-mysql/mysql.sock');
  assert.equal(socket,'/tmp/commit3-security/redis.sock');
  const db=new PrismaClient({datasources:{db:{url}},log:[]});
  const redis=createClient({socket:{path:socket},disableOfflineQueue:true});redis.on('error',()=>{});
  test.before(()=>redis.connect());
  test.after(async()=>{await db.$disconnect();await redis.quit();});
  const identityReq=(identity,cookie)=>({get:name=>name==='X-Salesbot-Token'?identity.token:identity.sessionId,cookies:cookie?{salesbot_session:cookie}:{}});
  test('server-issued identities isolate multiple conversations and reject fixation/mismatch',async()=>{
    const a=await issue(redis,db),b=await issue(redis,db);
    assert.notEqual(a.sessionId,b.sessionId);
    assert.equal(await authorize(redis,identityReq(a)),a.sessionId);
    await assert.rejects(authorize(redis,identityReq({...a,sessionId:b.sessionId})),{status:403});
    await assert.rejects(authorize(redis,identityReq(a,b.sessionId)),{status:403});
    await assert.rejects(authorize(redis,identityReq({...a,token:'f'.repeat(64)})),{status:403});
    await assert.rejects(authorize(redis,identityReq({...a,sessionId:'chosen-session'})),{status:403});
    assert.deepEqual((await db.salesConversation.findUnique({where:{id:b.sessionId}})).state.lead,{});
  });
  const full={name:'Customer',email:'customer@example.com',phone:'5551234567',company:'Company',projectDetails:'A long multi-sentence project. '.repeat(100),estimatedBudget:'$5000',timeline:'Next month'};
  const input=(revision=0)=>({requestId:randomUUID(),revision,message:'Next month'});
  const complete=async state=>{state.lead={...full};return {done:true,reply:'Captured'};};
  test('simultaneous completion, replay, stale answer and durable lead uniqueness',async()=>{
    const a=await issue(redis,db),op=input();let advances=0;
    const advance=async s=>{advances++;return complete(s);};
    const results=await Promise.all(Array.from({length:5},()=>acceptSalesOperation(db,a.sessionId,op,advance)));
    assert.equal(advances,1);results.forEach(r=>assert.deepEqual(r,results[0]));
    assert.equal(await db.lead.count({where:{conversationId:a.sessionId}}),1);
    assert.equal(await db.salesOperation.count({where:{conversationId:a.sessionId}}),1);
    await assert.rejects(acceptSalesOperation(db,a.sessionId,{...op,message:'different'},advance),{status:409});
    await assert.rejects(acceptSalesOperation(db,a.sessionId,input(),advance),{status:409});
    await acceptSalesOperation(db,a.sessionId,input(1),advance);assert.equal(advances,1);
    await assert.rejects(db.lead.create({data:{conversationId:a.sessionId}}),{code:'P2002'});
    assert.equal((await db.lead.findUnique({where:{conversationId:a.sessionId}})).projectDetails,full.projectDetails.trim());
  });
  test('sales notification claims are unique and SENT remains terminal after completion replay',async()=>{
    const {deliverSalesNotifications}=require('../../lib/captureStore.cjs');
    const a=await issue(redis,db),op=input();await acceptSalesOperation(db,a.sessionId,op,complete);
    const calls=new Map();
    const send=async(_payload,key)=>{calls.set(key,(calls.get(key)||0)+1);await new Promise(r=>setTimeout(r,20));return 'provider-id';};
    await Promise.allSettled(Array.from({length:4},()=>deliverSalesNotifications(db,a.sessionId,send)));
    await deliverSalesNotifications(db,a.sessionId,send);
    await acceptSalesOperation(db,a.sessionId,op,complete);
    await acceptSalesOperation(db,a.sessionId,input(1),complete);
    await deliverSalesNotifications(db,a.sessionId,send);
    assert.equal(calls.size,1);assert.ok([...calls.values()].every(n=>n===1));
    const rows=await db.captureNotification.findMany({where:{id:{startsWith:'sales:'+a.sessionId}}});
    assert.ok(rows.every(row=>row.state==='SENT'));
  });
  test('failure after notification creation rolls back the entire completion transaction',async()=>{
    const a=await issue(redis,db),op=input();
    const broken={$transaction:fn=>db.$transaction(tx=>fn(new Proxy(tx,{get(target,key){
      if(key==='salesOperation')return {...target.salesOperation,create:async()=>{await target.$executeRawUnsafe('INSERT INTO missing_completion_table VALUES (1)');}};
      return target[key];
    }})))};
    await assert.rejects(acceptSalesOperation(broken,a.sessionId,op,complete));
    assert.equal(await db.lead.count({where:{conversationId:a.sessionId}}),0);
    assert.equal(await db.captureNotification.count({where:{id:{startsWith:'sales:'+a.sessionId}}}),0);
    assert.equal((await db.salesConversation.findUnique({where:{id:a.sessionId}})).revision,0);
    await acceptSalesOperation(db,a.sessionId,op,complete);
    assert.equal(await db.lead.count({where:{conversationId:a.sessionId}}),1);
  });
  test('different simultaneous answers cannot overwrite an accepted answer or answer the next question',async()=>{
    const a=await issue(redis,db);
    const work=message=>acceptSalesOperation(db,a.sessionId,{...input(),message},async s=>{s.lead.name=message;return {reply:'Email?'};});
    const result=await Promise.allSettled([work('Alice'),work('Bob')]);
    assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(result.find(r=>r.status==='rejected').reason.status,409);
    const row=await db.salesConversation.findUnique({where:{id:a.sessionId}});assert.equal(row.revision,1);assert.ok(['Alice','Bob'].includes(row.state.lead.name));
  });
  test('failure during lead persistence rolls back state, operation, lead and notification atomically',async()=>{
    const a=await issue(redis,db),op=input();
    // Real transaction, deliberate MySQL rejection after the normal lead insert.
    const broken={$transaction:fn=>db.$transaction(tx=>fn(new Proxy(tx,{get(target,key){
      if(key==='lead')return {...target.lead,upsert:async args=>{await target.lead.upsert(args);await target.$executeRawUnsafe('INSERT INTO table_that_does_not_exist VALUES (1)');}};
      return target[key];
    }})))};
    await assert.rejects(acceptSalesOperation(broken,a.sessionId,op,complete));
    assert.equal(await db.lead.count({where:{conversationId:a.sessionId}}),0);
    assert.equal(await db.salesOperation.count({where:{conversationId:a.sessionId}}),0);
    assert.equal((await db.salesConversation.findUnique({where:{id:a.sessionId}})).revision,0);
    await acceptSalesOperation(db,a.sessionId,op,complete);
    assert.equal(await db.lead.count({where:{conversationId:a.sessionId}}),1);
  });
  test('handler completion and stale completed state cannot bypass required fields',async()=>{
    const {deliverSalesNotifications}=require('../../lib/captureStore.cjs');
    for(const missing of ['projectDetails','estimatedBudget','timeline']) {
      const a=await issue(redis,db);
      const response=await acceptSalesOperation(db,a.sessionId,input(),async state=>{
        state.lead={...full};delete state.lead[missing];state.completed=true;
        return {done:true,reply:'Premature completion'};
      });
      assert.equal(response.done,false);assert.notEqual(response.reply,'Premature completion');
      const row=await db.salesConversation.findUnique({where:{id:a.sessionId}});
      assert.equal(row.state.lastQuestionField,missing);assert.equal(row.state.completed,false);
      assert.equal(await db.captureNotification.count({where:{id:{startsWith:`sales:${a.sessionId}:`}}}),0);
      await deliverSalesNotifications(db,a.sessionId,()=>assert.fail('No delivery'));
    }
  });
  test('legacy initial events and invalid persisted completion never dispatch',async()=>{
    const {leadEmail}=require('../../lib/mailerlead.cjs');
    const {hash,deliverSalesNotifications}=require('../../lib/captureStore.cjs');
    const a=await issue(redis,db),payload=leadEmail(full);
    await db.captureNotification.create({data:{id:`sales:${a.sessionId}:initial`,payload,payloadHash:hash(payload)}});
    await deliverNotification(db,`sales:${a.sessionId}:initial`,()=>assert.fail('No legacy delivery'));
    await acceptSalesOperation(db,a.sessionId,input(),complete);
    await db.lead.update({where:{conversationId:a.sessionId},data:{timeline:null}});
    await deliverSalesNotifications(db,a.sessionId,()=>assert.fail('No incomplete delivery'));
  });
  test('final update failure preserves incomplete lead and cannot enqueue completion',async()=>{
    const a=await issue(redis,db);
    await acceptSalesOperation(db,a.sessionId,input(),async state=>{state.lead={...full};delete state.lead.timeline;return {done:false,reply:'Timeline?'};});
    const broken={$transaction:fn=>db.$transaction(tx=>fn(new Proxy(tx,{get(target,key){
      if(key==='lead')return {...target.lead,upsert:async args=>{await target.lead.upsert(args);throw new Error('synthetic persistence failure');}};
      return target[key];
    }})))};
    await assert.rejects(acceptSalesOperation(broken,a.sessionId,input(1),complete));
    assert.equal((await db.lead.findUnique({where:{conversationId:a.sessionId}})).timeline,null);
    assert.equal((await db.salesConversation.findUnique({where:{id:a.sessionId}})).state.completed,false);
    assert.equal(await db.captureNotification.count({where:{id:{startsWith:`sales:${a.sessionId}:`}}}),0);
  });
  test('uncommitted final values are invisible and only committed lead reaches provider',async()=>{
    const {deliverSalesNotifications}=require('../../lib/captureStore.cjs');
    const a=await issue(redis,db);
    await acceptSalesOperation(db,a.sessionId,input(),async state=>{state.lead={...full};delete state.lead.timeline;return {reply:'Timeline?'};});
    let release,entered;
    const gate=new Promise(resolve=>{release=resolve;}),ready=new Promise(resolve=>{entered=resolve;});
    const paused={$transaction:fn=>db.$transaction(tx=>fn(new Proxy(tx,{get(target,key){
      if(key==='lead')return {...target.lead,upsert:async args=>{const lead=await target.lead.upsert(args);entered();await gate;return lead;}};
      return target[key];
    }})),{timeout:10000})};
    const pending=acceptSalesOperation(paused,a.sessionId,input(1),complete);
    await ready;
    try {
      assert.equal((await db.lead.findUnique({where:{conversationId:a.sessionId}})).timeline,null);
      await deliverSalesNotifications(db,a.sessionId,()=>assert.fail('No delivery before commit'));
    } finally {release();}
    await pending;
    let calls=0;
    await deliverSalesNotifications(db,a.sessionId,async payload=>{
      calls++;
      const lead=await db.lead.findUnique({where:{conversationId:a.sessionId}});
      for(const field of Object.keys(full)) assert.ok(payload.text.includes(lead[field]));
      assert.equal(lead.timeline,full.timeline);return 'synthetic-provider';
    });
    assert.equal(calls,1);
  });
  test('sales delivery failure retries immutable payload with the same completion identity',async()=>{
    const {deliverSalesNotifications}=require('../../lib/captureStore.cjs');
    const a=await issue(redis,db);await acceptSalesOperation(db,a.sessionId,input(),complete);
    let original;
    await assert.rejects(deliverSalesNotifications(db,a.sessionId,async(payload,id)=>{original={payload,id};throw new Error('synthetic failure');}),{status:503});
    await deliverSalesNotifications(db,a.sessionId,async(payload,id)=>{assert.deepEqual({payload,id},original);return 'synthetic-provider';});
    await deliverSalesNotifications(db,a.sessionId,()=>assert.fail('SENT is terminal'));
  });
  const contact={name:'Customer',fromEmail:'customer@example.com',phone:'',message:'Hello there'};
  test('contact retries and concurrent notification send have one durable payload and one logical delivery',async()=>{
    const requestId=randomUUID();
    const ids=await Promise.all(Array.from({length:5},()=>acceptContact(db,requestId,contact)));
    assert.ok(ids.every(id=>id===ids[0]));
    let calls=0;const send=async()=>{calls++;await new Promise(r=>setTimeout(r,30));return 'provider-id';};
    const results=await Promise.allSettled(ids.map(id=>deliverNotification(db,id,send)));
    assert.ok(results.some(r=>r.status==='fulfilled'));assert.equal(calls,1);
    await deliverNotification(db,ids[0],send);assert.equal(calls,1);
    assert.equal((await db.captureNotification.findUnique({where:{id:ids[0]}})).state,'SENT');
    await assert.rejects(acceptContact(db,requestId,{...contact,message:'Changed'}),{status:409});
  });
  test('lost local acknowledgement uses the same provider key/payload; expiry requires review',async()=>{
    const id=await acceptContact(db,randomUUID(),contact);const delivered=new Map();let logical=0;
    const send=async(payload,key)=>{if(!delivered.has(key)){logical++;delivered.set(key,JSON.stringify(payload));}else assert.equal(JSON.stringify(payload),delivered.get(key));return 'provider-id';};
    const broken=new Proxy(db,{get(target,key){if(key==='captureNotification')return {...target.captureNotification,updateMany:async args=>{if(args.data.state==='SENT')throw new Error('lost DB ack');return target.captureNotification.updateMany(args);}};const value=target[key];return typeof value==='function'?value.bind(target):value;}});
    await assert.rejects(deliverNotification(broken,id,send),{status:503});
    await deliverNotification(db,id,send);assert.equal(logical,1);
    const old=await acceptContact(db,randomUUID(),contact);
    await db.captureNotification.update({where:{id:old},data:{state:'SENDING',firstSendAt:new Date(Date.now()-24*3600000)}});
    await assert.rejects(deliverNotification(db,old,()=>{throw new Error('Must never resend');}),{status:503});
    assert.equal((await db.captureNotification.findUnique({where:{id:old}})).state,'REVIEW');
  });
  test('returned provider failure is durable and retryable, never SENT',async()=>{
    const id=await acceptContact(db,randomUUID(),contact);
    await assert.rejects(deliverNotification(db,id,async()=>{throw new Error('private provider payload');}),e=>e.status===503&&!e.message.includes('private'));
    assert.equal((await db.captureNotification.findUnique({where:{id}})).state,'SENDING');
    await deliverNotification(db,id,async()=> 'provider-id');
    assert.equal((await db.captureNotification.findUnique({where:{id}})).state,'SENT');
  });
  test('direct leads enforce idempotency and budget String storage on real MySQL',async()=>{
    const id=randomUUID();const results=await Promise.all(Array.from({length:5},()=>acceptDirectLead(db,id,full)));
    assert.equal(new Set(results.map(r=>r.id)).size,1);assert.equal(results[0].estimatedBudget,'$5000');
    await assert.rejects(acceptDirectLead(db,id,{...full,name:'Different'}),{status:409});
  });
  test('atomic budget ceiling and idempotent refunds with real Redis',async()=>{
    const bucket={key:'test:ai:'+randomUUID(),cap:100};
    const results=await Promise.allSettled(Array.from({length:20},()=>reserve(redis,[bucket],30,90000)));
    const accepted=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
    assert.equal(accepted.length,3);assert.equal(await redis.get(bucket.key),'90');
    await Promise.all(accepted.map(r=>settle(redis,r,10)));assert.equal(await redis.get(bucket.key),'30');
    await settle(redis,accepted[0],10);assert.equal(await redis.get(bucket.key),'30');
    const second={key:'test:ai:'+randomUUID(),cap:1};
    await assert.rejects(reserve(redis,[bucket,second],30,90000),{status:429});assert.equal(await redis.get(bucket.key),'30');
  });
  test('corrupt accounting buckets fail before mutating any other bucket',async()=>{
    for(const corrupt of ['1.5','NaN','-1']) {
      const good={key:'test:ai:'+randomUUID(),cap:100},bad={key:'test:ai:'+randomUUID(),cap:100};
      await redis.set(bad.key,corrupt);
      await assert.rejects(reserve(redis,[good,bad],10,90000));assert.equal(await redis.get(good.key),null);
    }
  });
  const request={model:'gpt-4o-mini',messages:[{role:'user',content:'Ambiguous text'}],max_tokens:5};
  function ai(client,id,store=redis,env={AI_USER_DAILY_BUDGET_CENTS:'1'}) {return makeBudgetedOpenAI({client:{chat:{completions:{create:client}}},redis:store,conversationId:id,req:{salesbotIdentity:id,ip:'127.0.0.1',socket:{remoteAddress:'127.0.0.1'}},env}).chat.completions;}
  test('successful billable call reconciles a larger reservation against actual fractional-cent usage',async()=>{
    const id=randomUUID();await ai(async()=>({usage:{prompt_tokens:10,completion_tokens:2}}),id).create(request);
    const keys=await redis.keys('ai:cost:v3:user:*:'+id);assert.equal(keys.length,1);
    assert.equal(Number(await redis.get(keys[0])),costUnits({model:request.model,inputTokens:10,outputTokens:2}));
    assert.ok(reserveUnits(request)>Number(await redis.get(keys[0])));
  });
  test('determinable non-billable failure refunds; uncertain failures retain reservation',async()=>{
    for (const status of [400,429,500,undefined]) {
      const id=randomUUID();await assert.rejects(ai(async()=>{throw Object.assign(new Error('PRIVATE'),{status});},id).create(request),{status:503});
      const keys=await redis.keys('ai:cost:v3:user:*:'+id);
      assert.equal(Number(await redis.get(keys[0])),[400,429].includes(status)?0:reserveUnits(request));
    }
  });
  test('Redis reservation and reconciliation failures fail closed',async()=>{
    let calls=0;const id=randomUUID();
    await assert.rejects(ai(async()=>{calls++;},id,{eval:async()=>{throw new Error('PRIVATE');}}).create(request),{status:503});assert.equal(calls,0);
    let evaluations=0;
    const store=new Proxy(redis,{get(target,key){if(key==='eval')return (...args)=>{if(++evaluations===3)throw new Error('accounting unavailable');return target.eval(...args);};const v=target[key];return typeof v==='function'?v.bind(target):v;}});
    await assert.rejects(ai(async()=>({usage:{prompt_tokens:10,completion_tokens:2}}),id,store).create(request),{status:503});
    const keys=await redis.keys('ai:cost:v3:user:*:'+id);assert.equal(Number(await redis.get(keys[0])),reserveUnits(request));
  });
  test('concurrent actual AI calls cannot pass a configured global ceiling',async()=>{
    // Unique global day namespace via a Redis adapter, leaving other tests alone.
    const prefix='test:'+randomUUID()+':';
    const store={eval:(script,options)=>redis.eval(script,{...options,keys:options.keys.map(k=>prefix+k)})};
    let calls=0;let release;const gate=new Promise(r=>release=r);
    const work=Array.from({length:70},()=>ai(async()=>{calls++;await gate;throw new Error('uncertain');},randomUUID(),store,{AI_DAILY_BUDGET_CENTS:'1'}).create(request).catch(e=>e.status));
    await new Promise(r=>setTimeout(r,100));
    assert.ok(calls>0);assert.ok(calls<=Math.floor(UNITS_PER_CENT/reserveUnits(request)));
    release();await Promise.all(work);
    const keys=await redis.keys(prefix+'ai:cost:v3:global:*');assert.ok(Number(await redis.get(keys[0]))<=UNITS_PER_CENT);
  });
}
