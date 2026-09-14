const test = require('node:test');
const assert = require('node:assert/strict');
const {leadInput,contactInput,limits,salesInput} = require('../../lib/captureInput.cjs');
const {leadEmail} = require('../../lib/mailerlead.cjs');
const {contactEmail} = require('../../lib/sendContactEmail.cjs');
const {sendCaptureEmail} = require('../../lib/captureEmail.cjs');
const {randomUUID} = require('node:crypto');
for (const field of Object.keys(limits)) {
  for (const value of [null,[],{},true,123]) test(`lead ${field} rejects ${JSON.stringify(value)} without coercion`,()=>{
    assert.throws(()=>leadInput({name:'Customer',[field]:value}));
  });
  test(`lead ${field} enforces database/product length`,()=>{
    const max=limits[field];
    if (field!=='email') assert.equal(leadInput({name:'Customer',[field]:'x'.repeat(max)})[field].length,max);
    assert.throws(()=>leadInput({name:'Customer',[field]:'x'.repeat(max+1)}));
  });
}
for (const field of ['name','email','phone','message']) for (const value of [null,[],{},false,1]) test(`contact ${field} rejects ${JSON.stringify(value)}`,()=>{
  assert.throws(()=>contactInput({name:'Customer',email:'customer@example.com',message:'Hello there',[field]:value}));
});
test('real email syntax, string budget, and multi-sentence project text are preserved',()=>{
  for (const email of ['bad','person@@example.com','<person@example.com>','Person <person@example.com>']) assert.throws(()=>leadInput({email}));
  const projectDetails='Multi-sentence description. More detail. '.repeat(100);
  assert.deepEqual(leadInput({email:'Person@example.com',estimatedBudget:'$2,500–$5,000',projectDetails}),{email:'Person@example.com',projectDetails:projectDetails.trim(),estimatedBudget:'$2,500–$5,000'});
  assert.throws(()=>salesInput({message:'x',requestId:randomUUID(),revision:'0'}));
});
test('all email HTML values are contextually escaped; plain text retains legitimate content',()=>{
  const hostile=`<a href="x?x='&x=1'">Click</a> &lt;script&gt;`;
  const data=Object.fromEntries(Object.keys(limits).map(k=>[k,k==='email'?'a&b@example.com':hostile]));
  for (const email of [leadEmail(data),contactEmail({name:hostile,fromEmail:data.email,phone:hostile,message:hostile})]) {
    assert.ok(!email.html.includes('<a '));assert.ok(!email.html.includes('<script'));
    assert.ok(email.html.includes('&lt;a href=&quot;'));
    assert.ok(email.html.includes('&#39;&amp;x=1&#39;'));
    assert.ok(email.html.includes('&amp;lt;script&amp;gt;'));
    assert.ok(email.html.includes('a&amp;b@example.com'));
    assert.ok(email.text.includes(hostile));
  }
});
for (const outcome of ['returned-error','throw','missing-id']) test(`mail ${outcome} cannot report confirmed acceptance or expose provider internals`,async()=>{
  const client={emails:{send:async()=>{if(outcome==='throw')throw new Error('PRIVATE');return outcome==='returned-error'?{error:{message:'PRIVATE'}}:{data:{}};}}};
  await assert.rejects(sendCaptureEmail({},'fixed-key',client),error=>error.status===503&&!error.message.includes('PRIVATE'));
});
test('provider receives the fixed idempotency key and returns acknowledgement',async()=>{
  assert.equal(await sendCaptureEmail({text:'hello'},'fixed-key',{emails:{send:async(payload,options)=>{assert.equal(options.idempotencyKey,'fixed-key');assert.ok(options.signal instanceof AbortSignal);return {data:{id:'provider-id'}};}}}),'provider-id');
});
const {makeBudgetedOpenAI}=require('../../middleware/aiCostLimiter.cjs');
for(const env of [{AI_DAILY_BUDGET_CENTS:'-1'},{AI_DAILY_BUDGET_CENTS:'NaN'},{AI_DAILY_BUDGET_CENTS:'1.5'},{AI_COST_TTL_SECONDS:'1'}])test(`invalid AI configuration ${JSON.stringify(env)} fails before reservation/provider`,async()=>{
  let calls=0;
  const id=randomUUID();const ai=makeBudgetedOpenAI({client:{chat:{completions:{create:async()=>{calls++;}}}},redis:{eval:async()=>{calls++;}},req:{salesbotIdentity:id,ip:'127.0.0.1'},conversationId:id,env});
  await assert.rejects(ai.chat.completions.create({model:'gpt-4o-mini',messages:[{role:'user',content:'hello'}],max_tokens:5}),{status:503});assert.equal(calls,0);
});
test('unknown model and wrong authorization never enter accounting/provider',async()=>{
  let calls=0;const id=randomUUID(),client={chat:{completions:{create:async()=>{calls++;}}}},redis={eval:async()=>{calls++;}};
  const wrong=makeBudgetedOpenAI({client,redis,req:{salesbotIdentity:randomUUID()},conversationId:id});
  await assert.rejects(wrong.chat.completions.create({model:'gpt-4o-mini',messages:[{role:'user',content:'hello'}],max_tokens:5}),{status:403});
  const unknown=makeBudgetedOpenAI({client,redis,req:{salesbotIdentity:id},conversationId:id});
  await assert.rejects(unknown.chat.completions.create({model:'unknown',messages:[{role:'user',content:'hello'}],max_tokens:5}),{status:503});assert.equal(calls,0);
});
test('client-selected identity/ownership fields are rejected, not silently preferred',()=>{
  assert.throws(()=>salesInput({requestId:randomUUID(),revision:0,message:'hello',sessionId:randomUUID()}));
  assert.throws(()=>leadInput({name:'Customer',conversationId:randomUUID()}));
  assert.throws(()=>contactInput({name:'Customer',email:'customer@example.com',message:'Hello there',fromEmail:'other@example.com'}));
});

test('prototype property names cannot bypass model pricing with disabled monetary caps',async()=>{
  const {reserveUnits}=require('../../lib/aiCost.cjs');
  for(const model of ['constructor','toString','__proto__',null,{}]) assert.throws(()=>reserveUnits({model,messages:[{role:'user',content:'hello'}],max_tokens:5}));
});
