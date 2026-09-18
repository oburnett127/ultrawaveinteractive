process.env.EMAIL_FROM='sender@example.test';
process.env.SALES_TEAM_EMAIL='sales@example.test';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module');
const express=require('express'),cookieParser=require('cookie-parser');
const {PrismaClient}=require('@prisma/client');
const {createClient}=require('redis');
const {makeRateLimit}=require('../../middleware/securityRateLimit.cjs');
const {makeCaptureIngress}=require('../../middleware/captureIngress.cjs');
const store=require('../../lib/captureStore.cjs');
const {sendCaptureEmail}=require('../../lib/captureEmail.cjs');
const {issue}=require('../../lib/salesbotIdentity.cjs');
const verifyPuzzle=require('../../lib/verifyPuzzle.cjs');
const url=process.env.CAPTURE_TEST_DATABASE_URL,socket=process.env.SECURITY_TEST_REDIS_SOCKET;
function load(file,deps){const full=path.resolve(__dirname,'../..',file),module={exports:{}},local=createRequire(full);vm.runInNewContext(fs.readFileSync(full,'utf8'),{module,require:n=>n in deps?deps[n]:local(n),process:{env:{...process.env,NODE_ENV:"production",LEADS_API_TOKEN:"synthetic-leads",OPENAI_API_KEY:"synthetic",OPENAI_MODEL:"gpt-4o-mini"}},Buffer,Date,console});return module.exports;}
if(!url||!socket)test('capture HTTP integration needs isolated stores',{skip:true},()=>{});
else {
  const parsed=new URL(url);assert.equal(parsed.pathname,'/capture_integrity_test');assert.ok(['localhost','127.0.0.1','mysql'].includes(parsed.hostname));assert.equal(parsed.searchParams.get('socket'),'/tmp/commit4-mysql/mysql.sock');assert.equal(socket,'/tmp/commit3-security/redis.sock');
  const db=new PrismaClient({datasources:{db:{url}},log:[]}),redis=createClient({socket:{path:socket}});redis.on('error',()=>{});
  test.before(()=>redis.connect());test.after(async()=>{await db.$disconnect();await redis.quit();});
  async function appFor(t,{database=db,limit=100,provider=async()=>({usage:{prompt_tokens:10,completion_tokens:1},choices:[{message:{content:'YES'}}]}),mail=async()=>({data:{id:randomUUID()}}),redisProvider=async()=>redis}={}) {
    const app=express();app.set('trust proxy',1);app.use(cookieParser(),makeCaptureIngress(name=>makeRateLimit({name,limit,windowSeconds:60,redisProvider})),express.json());
    const deps={
      '../lib/capturePrisma.cjs':database,'../lib/redis.cjs':{getRedis:redisProvider},
      openai:class {chat={completions:{create:provider}};},
      '../lib/captureStore.cjs':{...store,deliverNotification:(db,id)=>store.deliverNotification(db,id,(payload,key)=>sendCaptureEmail(payload,key,{emails:{send:mail}})),deliverSalesNotifications:(db,id)=>store.deliverSalesNotifications(db,id,(payload,key)=>sendCaptureEmail(payload,key,{emails:{send:mail}}))},
      '../lib/verifyRecaptchaToken.cjs':async(token,action)=>({success:token==='synthetic'&&action==='contact_form'}),
    };
    for(const [route,file] of [['/api/salesbot/challenge','salesbotChallenge'],['/api/salesbot/init','salesbotInit','salesbotInit'],['/api/salesbot','salesbot','salesbot'],['/api/contact','contact','contact'],['/api/leads','leads','leads']]) app.use(route,load(`routes/${file}.route.cjs`,deps));
    const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});t.after(()=>new Promise(r=>server.close(r)));
    const address='2001:db8:'+randomUUID().replaceAll('-','').slice(0,24).match(/.{4}/g).join(':');
    return async(route,body,identity={},extra={})=>{const res=await fetch(`http://127.0.0.1:${server.address().port}${route}`,{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':address,'X-Leads-Api-Key':'synthetic-leads',...(identity.sessionId?{'X-Salesbot-Session':identity.sessionId}:{}),...(identity.token?{'X-Salesbot-Token':identity.token}:{}),...extra},body:typeof body==='string'?body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
  }
  const op=(message,revision=0)=>({message,revision,requestId:randomUUID()});
  test('malformed JSON is bounded and consumes the canonical capture IP limit',async t=>{
    let calls=0;const post=await appFor(t,{limit:1,provider:async()=>{calls++;}});
    const first=await post('/api/salesbot','{"privateCustomerText":');
    assert.equal(first.status,400);assert.equal(first.body.error,'Invalid request body.');
    assert.equal((await post('/api/salesbot',{})).status,429);assert.equal(calls,0);
  });
  test('concurrent HTTP challenge redemption creates exactly one MySQL conversation and cannot select another',async t=>{
    const post=await appFor(t),other=await issue(redis,db);
    const challenge=(await post('/api/salesbot/challenge',{})).body;
    let nonce=0;while(!verifyPuzzle(challenge.seed,String(nonce)))nonce++;
    const proof={challengeId:challenge.challengeId,solution:String(nonce)};
    const before=await db.salesConversation.count();
    const results=await Promise.all(Array.from({length:16},()=>post('/api/salesbot/init',proof,{sessionId:other.sessionId})));
    assert.equal(results.filter(r=>r.status===200).length,1);
    assert.equal(results.filter(r=>r.status===400).length,15);
    const result=results.find(r=>r.status===200);
    assert.equal(await db.salesConversation.count(),before+1);
    assert.equal((await post('/api/salesbot/init',proof)).status,400);
    assert.equal(await db.salesConversation.count(),before+1);
    assert.equal(result.status,200);assert.notEqual(result.body.sessionId,other.sessionId);
    assert.equal((await post('/api/salesbot',op('hi'),{sessionId:other.sessionId,token:result.body.token})).status,403);
    const resumed=await post('/api/salesbot/init',{},result.body);assert.equal(resumed.status,200);assert.equal(resumed.body.sessionId,result.body.sessionId);
  });
  test('missing/invalid authorization, rate limits and local replies perform zero OpenAI calls and reservations',async t=>{
    let calls=0;const post=await appFor(t,{limit:4,provider:async()=>{calls++;throw new Error('No call expected');}}),id=await issue(redis,db);
    const before=(await redis.keys('ai:cost:v3:reservation:*')).length;
    assert.equal((await post('/api/salesbot',op('website'))).status,403);
    assert.equal((await post('/api/salesbot',op('website'),{...id,token:'f'.repeat(64)})).status,403);
    assert.equal((await post('/api/salesbot',op('hi'),id)).status,200);
    assert.equal((await post('/api/salesbot',op('website',1),id)).status,200);
    assert.equal((await post('/api/salesbot',op('ambiguous',2),id)).status,429);
    assert.equal(calls,0);assert.equal((await redis.keys('ai:cost:v3:reservation:*')).length,before);
  });
  test('real seven-field HTTP flow captures one lead, one completion notification, and replays completion',async t=>{
    let mails=0,calls=0;const rendered=[];const post=await appFor(t,{provider:async()=>{calls++;throw new Error('Lead answers should be local');},mail:async payload=>{rendered.push(payload);mails++;return {data:{id:randomUUID()}};}});
    const id=await issue(redis,db);let revision=0;
    const values=['website','Alice','alice@example.com','5551234567','Acme','A website project with multiple sentences. It needs booking.','$5000','Next month'];
    let last,lastOperation;
    for(const message of values){lastOperation=op(message,revision);last=await post('/api/salesbot',lastOperation,id);assert.equal(last.status,200,JSON.stringify(last));revision=last.body.revision;assert.equal(mails,message===values.at(-1)?1:0);assert.equal(await db.captureNotification.count({where:{id:{startsWith:`sales:${id.sessionId}:`}}}),message===values.at(-1)?1:0);}
    assert.equal(last.body.done,true);assert.equal(calls,0);assert.equal(mails,1);
    const replay=await post('/api/salesbot',lastOperation,id);assert.deepEqual(replay.body,last.body);assert.equal(mails,1);
    const lead=await db.lead.findUnique({where:{conversationId:id.sessionId}});assert.equal(lead.name,'Alice');assert.equal(lead.estimatedBudget,'$5000');
    for(const [index,field] of ['name','email','phone','company','projectDetails','estimatedBudget','timeline'].entries()){assert.equal(lead[field],values[index+1]);assert.ok(rendered[0].text.includes(lead[field]));assert.ok(rendered[0].html.includes(lead[field]));}
    assert.doesNotMatch(rendered[0].text,/Not provided/);
    if(process.env.SALESBOT_EVIDENCE_FILE) fs.writeFileSync(process.env.SALESBOT_EVIDENCE_FILE,JSON.stringify({lead:Object.fromEntries(['name','email','phone','company','projectDetails','estimatedBudget','timeline'].map(field=>[field,lead[field]])),email:rendered[0],notifications:mails},null,2));
    assert.equal((await post('/api/salesbot',op('website'),id,{'Cookie':'salesbot_session='+randomUUID()})).status,403);
  });
  test('out-of-order timeline is recorded, placeholders rejected, budget still requested',async t=>{
    let mails=0;const post=await appFor(t,{mail:async()=>{mails++;return {data:{id:'synthetic-provider'}};}}),id=await issue(redis,db);
    const values=['website','Alice','alice@example.com','5551234567','Acme','Booking website','Timeline: flexible'];
    for(let revision=0;revision<values.length;revision++) {
      const response=await post('/api/salesbot',op(values[revision],revision),id);
      assert.equal(response.status,200);assert.equal(response.body.done,false);assert.equal(mails,0);
      if(revision===6) assert.match(response.body.reply,/Step 6 of 7/);
    }
    for(const value of ['Not provided','null','undefined','   ']) assert.equal((await post('/api/salesbot',op(value,7),id)).status,400);
    assert.equal(mails,0);
    const final=op('undecided',7);
    const results=await Promise.all([post('/api/salesbot',final,id),post('/api/salesbot',final,id)]);
    assert.ok(results.some(r=>r.status===200));
    const replay=await post('/api/salesbot',final,id);assert.equal(replay.body.done,true);assert.equal(mails,1);
    const lead=await db.lead.findUnique({where:{conversationId:id.sessionId}});
    assert.equal(lead.estimatedBudget,'undecided');assert.equal(lead.timeline,'flexible');
    const resumed=await post('/api/salesbot/init',{},id);assert.equal(resumed.status,200);assert.equal(mails,1);
  });
  test('valid Unicode, acknowledgement-like answers and storage-boundary descriptions remain local and intact',async t=>{
    const post=await appFor(t,{provider:async()=>{throw new Error('Valid field answers must remain local');}}),id=await issue(redis,db);
    const values=['okay','李小龍',"person@example.com",'5551234567','None','多'.repeat(5000),'unknown','soon'];
    for(let revision=0;revision<values.length;revision++) assert.equal((await post('/api/salesbot',op(values[revision],revision),id)).status,200);
    const lead=await db.lead.findUnique({where:{conversationId:id.sessionId}});
    assert.equal(lead.name,values[1]);assert.equal(lead.company,'None');assert.equal(lead.projectDetails,values[5]);assert.equal(lead.estimatedBudget,'unknown');
  });
  test('HTTP wrong types/lengths are rejected before database access; persistence errors are bounded',async t=>{
    let calls=0;
    const database=new Proxy({},{get(){calls++;throw new Error('PRIVATE DATABASE');}});
    const post=await appFor(t,{database});
    for(const body of [{email:[],name:'Customer'},{email:'not-email'},{name:'Customer',estimatedBudget:500},{name:'Customer',projectDetails:'x'.repeat(5001)}]) assert.equal((await post('/api/leads',{...body,requestId:randomUUID()})).status,400);
    assert.equal(calls,0);
    const result=await post('/api/leads',{name:'Customer',requestId:randomUUID()});assert.equal(result.status,503);assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  });
  test('contact rejects provider returned errors and persists same retry identity without duplicate mail',async t=>{
    let fail=true,sends=0;const post=await appFor(t,{mail:async()=>{sends++;return fail?{error:{message:'PRIVATE RESEND'}}:{data:{id:'provider'}};}});
    const body={name:'Customer',email:'customer@example.com',message:'Hello team',phone:'',requestId:randomUUID(),recaptchaToken:'synthetic'};
    const failure=await post('/api/contact',body);assert.equal(failure.status,503);assert.equal(failure.body.ok,false);assert.ok(!JSON.stringify(failure).includes('PRIVATE'));
    fail=false;assert.equal((await post('/api/contact',body)).status,200);assert.equal((await post('/api/contact',body)).status,200);assert.equal(sends,2);
    assert.equal((await post('/api/contact',{...body,recaptchaToken:'invalid'})).status,400);
  });
  test('contact persistence failure never calls provider and never reports receipt',async t=>{
    let mails=0;const database={captureNotification:{create:async()=>{throw new Error('PRIVATE');}}};const post=await appFor(t,{database,mail:async()=>{mails++;}});
    const result=await post('/api/contact',{name:'Customer',email:'customer@example.com',message:'Hello team',requestId:randomUUID(),recaptchaToken:'synthetic'});
    assert.equal(result.status,503);assert.equal(mails,0);assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  });
  test('capture endpoints fail closed on Redis outage before provider/database work',async t=>{
    let calls=0;const post=await appFor(t,{redisProvider:async()=>{throw new Error('PRIVATE');},provider:async()=>{calls++;}});
    for(const route of ['/api/salesbot','/api/salesbot/init','/api/contact','/api/leads']) assert.equal((await post(route,{})).status,503);
    assert.equal(calls,0);
  });
}
