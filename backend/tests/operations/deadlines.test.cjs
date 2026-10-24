const test = require('node:test');
const assert = require('node:assert/strict');
const { makeVerifier } = require('../../lib/verifyRecaptchaToken.cjs');
const { Resend } = require('resend');
const { OpenAI } = require('openai');
const { sendCaptureEmail } = require('../../lib/captureEmail.cjs');
function stalled(_url, options) {
  return new Promise((resolve,reject) => {
    if(options.signal.aborted) return reject(options.signal.reason);
    options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});
  });
}
test('reCAPTCHA network stall aborts and returns a bounded safe denial', async () => {
  const keepAlive=setTimeout(()=>{},1000);
  try { const verify=makeVerifier({env:{RECAPTCHA_SECRET_KEY:'synthetic'},timeoutMs:10,fetchImpl:stalled});
    assert.deepEqual(await verify('synthetic','login'),{success:false,error:'verification-unavailable'});
  } finally {clearTimeout(keepAlive);}
});
test('real Resend SDK forwards abort and immutable idempotency at its network boundary without retries', async t => {
  const original=global.fetch, timeout=AbortSignal.timeout;
  let calls=0, requested;
  global.fetch=async(url,options)=>{calls++;assert.equal(url,'https://api.resend.com/emails');assert.equal(new Headers(options.headers).get('Idempotency-Key'),'stable-intent');return stalled(url,options);};
  AbortSignal.timeout=ms=>{requested=ms;return timeout(10);};
  t.after(()=>{global.fetch=original;AbortSignal.timeout=timeout;});
  const keepAlive=setTimeout(()=>{},1000);t.after(()=>clearTimeout(keepAlive));
  await assert.rejects(sendCaptureEmail({from:'sender@example.test',to:'to@example.test',text:'synthetic'},'stable-intent',new Resend('synthetic')), /delivery is not confirmed/);
  assert.equal(requested,10000);assert.equal(calls,1);
});
test('OpenAI SDK aborts a stalled request with retries disabled', async () => {
  let calls=0,aborted=false;
  const client=new OpenAI({apiKey:'synthetic',timeout:15,maxRetries:0,fetch:async(url,options)=>{calls++;try{return await stalled(url,options);}finally{aborted=options.signal.aborted;}}});
  await assert.rejects(client.chat.completions.create({model:'synthetic',messages:[]}),/timed out/i);
  assert.equal(calls,1);assert.equal(aborted,true);
});
const { providerFetch } = require('../../lib/providerFetch.cjs');
test('provider deadline covers stalled response body, and request abort propagates', async () => {
  for(const cancel of [false,true]) {
    let signal;
    const fetchImpl=async(_url,options)=>{signal=options.signal;return {arrayBuffer:()=>stalled('',options)};};
    const controller=new AbortController();
    const pending=providerFetch(15,fetchImpl)('https://provider.example.test',{signal:controller.signal});
    if(cancel)controller.abort();
    await assert.rejects(pending);assert.equal(signal.aborted,true);
  }
});
test('provider success removes cancellation listener and clears timer', async () => {
  const controller=new AbortController();let signal;
  const response=await providerFetch(15,async(_url,options)=>{signal=options.signal;return new Response('{}');})('https://provider.example.test',{signal:controller.signal});
  assert.deepEqual(await response.json(),{});controller.abort();await new Promise(r=>setTimeout(r,25));assert.equal(signal.aborted,false);
});
test('provider boundary preserves successful empty responses', async () => {
  const response = await providerFetch(15, async () => new Response(null, { status: 204 }))('https://provider.example.test');
  assert.equal(response.status, 204);
  assert.equal(await response.text(), '');
});
test('Square SDK uses no retries and aborts stalled body without inventing a payment outcome', async () => {
  const { SquareClient }=require('square');let calls=0;
  const square=new SquareClient({token:'synthetic',fetch:providerFetch(15,async(_url,options)=>{calls++;return {arrayBuffer:()=>stalled('',options)};})});
  await assert.rejects(square.payments.create({sourceId:'synthetic',idempotencyKey:'stable-intent',amountMoney:{amount:1n,currency:'USD'}},{timeoutInSeconds:0.03,maxRetries:0}));
  assert.equal(calls,1);
});
test('OTP email network stall has a ten-second contract and no retry',async t=>{
  const original=global.fetch,timeout=AbortSignal.timeout;let requested,calls=0;
  const key=process.env.RESEND_API_KEY;process.env.RESEND_API_KEY='synthetic';
  global.fetch=(url,options)=>{calls++;return stalled(url,options);};AbortSignal.timeout=ms=>{requested=ms;return timeout(10);};
  const keepAlive=setTimeout(()=>{},1000);
  t.after(()=>{global.fetch=original;AbortSignal.timeout=timeout;clearTimeout(keepAlive);if(key===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=key;});
  const result=await require('../../lib/sendOtpEmail.cjs').sendOtpEmail('synthetic@example.test','synthetic');
  assert.ok(result.error);assert.equal(requested,10000);assert.equal(calls,1);
});
