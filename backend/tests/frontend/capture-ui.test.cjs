const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {randomUUID,randomBytes}=require('node:crypto');
const {JSDOM}=require('jsdom');
const {makeSalesChatClient}=require('../../../frontend/lib/salesChatClient.cjs');
const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
function memory(initial={}){const data=new Map(Object.entries(initial));return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
function locks(){const active=new Set();return {request:async(name,_options,fn)=>{if(active.has(name))return fn(null);active.add(name);try{return await fn({name});}finally{active.delete(name);}}};}
function server(){const identities=new Map(),requests=[];return {requests,fetch:async(url,options)=>{
  const body=JSON.parse(options.body);requests.push({url,options,body});
  if(url.endsWith('/challenge'))return response({ok:true,challengeId:randomBytes(32).toString('hex'),seed:randomBytes(32).toString('hex'),version:1,difficulty:12,expiresIn:60});
  if(url.endsWith('/init')){
    const token=options.headers['X-Salesbot-Token'];
    if(token){const existing=identities.get(token);return response({ok:true,...existing});}
    const sessionId=randomUUID(),newToken=randomUUID(),data={sessionId,token:newToken,revision:0,messages:[]};identities.set(newToken,data);return response({ok:true,...data});
  }
  return response({ok:true,revision:body.revision+1,reply:'Next question',messages:[{role:'user',content:body.message},{role:'assistant',content:'Next question'}]});
}};}
test('sales client uses server-issued identity and stable operation ID after uncertain failure',async()=>{
 const s=server(),storage=memory();let fail=true;
 const client=makeSalesChatClient({storage,locks:locks(),uuid:randomUUID,solvePuzzle:async()=> 'proof',fetchImpl:async(url,options)=>{if(url==='/api/salesbot'&&fail){s.requests.push({url,options,body:JSON.parse(options.body)});throw new Error('lost response');}return s.fetch(url,options);}});
 const initialized=await client.initialize();
 await assert.rejects(client.send('website'));fail=false;
 await client.send('website');
 const requests=s.requests.filter(r=>r.url==='/api/salesbot');assert.deepEqual(requests[0].body,requests[1].body);
 assert.equal(requests[0].options.headers['X-Salesbot-Session'],initialized.sessionId);
 assert.notEqual(initialized.sessionId,s.requests[0].options.headers['X-Salesbot-Session']);
 client.close();
});
test('cloned tab storage cannot mutate the independently locked conversation',async()=>{
 const s=server(),lockManager=locks(),storage=memory();
 const create=storage=>makeSalesChatClient({storage,locks:lockManager,uuid:randomUUID,solvePuzzle:async()=> 'proof',fetchImpl:s.fetch});
 const first=create(storage),a=await first.initialize();
 const second=create(memory({'salesbot.v2':storage.getItem('salesbot.v2')})),b=await second.initialize();
 assert.notEqual(a.sessionId,b.sessionId);assert.notEqual(a.token,b.token);
 first.close();second.close();
});
test('page reload resumes only with the stored token; pending operation survives',async()=>{
 const s=server(),storage=memory(),lockManager=locks();
 const make=fetchImpl=>makeSalesChatClient({storage,locks:lockManager,uuid:randomUUID,solvePuzzle:async()=> 'proof',fetchImpl});
 const first=make(async(url,options)=>{if(url==='/api/salesbot')throw new Error('lost');return s.fetch(url,options);});
 const a=await first.initialize();await assert.rejects(first.send('website'));first.close();await new Promise(r=>setImmediate(r));
 const second=make(s.fetch),b=await second.initialize();assert.equal(a.sessionId,b.sessionId);assert.equal(b.pending.message,'website');
 await second.send('website');assert.equal(s.requests.at(-1).body.requestId,a.pending.requestId);second.close();
});
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://example.test'});
global.window=dom.window;global.document=dom.window.document;global.IS_REACT_ACT_ENVIRONMENT=true;
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');
const swc=require(require.resolve('next/dist/build/swc',{paths:[path.resolve(__dirname,'../../../frontend')]}));
test.before(()=>swc.loadBindings());test.after(()=>dom.window.close());
async function mountContact(t,fetchImpl){
 const source=fs.readFileSync(path.resolve(__dirname,'../../../frontend/components/ContactForm.jsx'),'utf8');
 const compiled=await swc.transform(source,{filename:'ContactForm.jsx',jsc:{parser:{syntax:'ecmascript',jsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
 const module={exports:{}};window.grecaptcha={execute:async()=> 'synthetic'};
 vm.runInNewContext(compiled.code,{module,exports:module.exports,require:n=>n.endsWith('.css')?{}:n==='next/script'?{__esModule:true,default:()=>null}:require(n),window,document,sessionStorage:window.sessionStorage,crypto:{randomUUID},fetch:fetchImpl,process:{env:{NEXT_PUBLIC_RECAPTCHA_SITE_KEY:'synthetic'}},setTimeout,clearTimeout,console});
 const container=document.createElement('div');document.body.appendChild(container);const root=createRoot(container);
 await act(async()=>root.render(React.createElement(module.exports.default)));
 t.after(async()=>{await act(async()=>root.unmount());container.remove();window.sessionStorage.clear();});
 return container;
}
async function input(element,value){await act(async()=>{const proto=element.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(element,value);element.dispatchEvent(new window.Event('input',{bubbles:true}));});}
async function submit(container){await act(async()=>container.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));}
for(const failure of ['503','false-success','network'])test(`contact retains content and request identity after ${failure}`,async t=>{
 let fail=true;const bodies=[];
 const container=await mountContact(t,async(_url,options)=>{bodies.push(JSON.parse(options.body));if(fail){if(failure==='network')throw new Error('lost');return response({ok:false,error:'Delivery not confirmed'},failure==='503'?503:200);}return response({ok:true});});
 for(const [name,value]of Object.entries({name:'Customer',email:'customer@example.com',message:'Please build a website.'}))await input(container.querySelector(`[name="${name}"]`),value);
 await submit(container);if(failure==='network')await act(async()=>new Promise(r=>setTimeout(r,550)));assert.equal(container.querySelector('textarea').value,'Please build a website.');assert.ok(container.querySelector('[role="alert"]'));assert.ok(!container.textContent.includes('Message accepted for delivery!'));
 fail=false;await submit(container);assert.equal(container.querySelector('textarea').value,'');assert.ok(container.textContent.includes('Message accepted for delivery!'));
 assert.equal(new Set(bodies.map(b=>b.requestId)).size,1);
});
test('transient resume failure retains ownership and never starts a second conversation',async()=>{
 const s=server(),storage=memory(),lockManager=locks();
 const first=makeSalesChatClient({storage,locks:lockManager,uuid:randomUUID,solvePuzzle:async()=> 'proof',fetchImpl:s.fetch});
 const original=await first.initialize();first.close();await new Promise(r=>setImmediate(r));
 let fail=true;
 const reloaded=makeSalesChatClient({storage,locks:lockManager,uuid:randomUUID,solvePuzzle:async()=>{throw new Error('Must not create another conversation');},fetchImpl:async(url,options)=>fail?response({ok:false},503):s.fetch(url,options)});
 await assert.rejects(reloaded.initialize());fail=false;
 assert.equal((await reloaded.initialize()).sessionId,original.sessionId);reloaded.close();
});
test('expired authorization cannot silently replace a conversation with an unconfirmed operation',async()=>{
 const s=server(),storage=memory(),lockManager=locks();
 const first=makeSalesChatClient({storage,locks:lockManager,uuid:randomUUID,solvePuzzle:async()=> 'proof',fetchImpl:async(url,options)=>{if(url==='/api/salesbot')throw new Error('lost');return s.fetch(url,options);}});
 const original=await first.initialize();await assert.rejects(first.send('website'));first.close();await new Promise(r=>setImmediate(r));
 const second=makeSalesChatClient({storage,locks:lockManager,uuid:randomUUID,solvePuzzle:async()=>{throw new Error('Must not replace');},fetchImpl:async()=>response({ok:false},403)});
 await assert.rejects(second.initialize(),/unconfirmed message/);
 assert.equal(JSON.parse(storage.getItem('salesbot.v2')).sessionId,original.sessionId);
 assert.ok(JSON.parse(storage.getItem('salesbot.v2')).pending);second.close();
});
test('reload without Web Locks retains the authorized identity and pending retry',async()=>{
 const s=server(),storage=memory();
 const first=makeSalesChatClient({storage,uuid:randomUUID,solvePuzzle:async()=> 'proof',fetchImpl:async(url,options)=>{if(url==='/api/salesbot')throw new Error('lost');return s.fetch(url,options);}});
 const original=await first.initialize();await assert.rejects(first.send('website'));first.close();
 const second=makeSalesChatClient({storage,uuid:randomUUID,solvePuzzle:async()=>{throw new Error('Must resume');},fetchImpl:s.fetch});
 assert.equal((await second.initialize()).sessionId,original.sessionId);
 await second.send('website');assert.equal(s.requests.at(-1).body.requestId,original.pending.requestId);second.close();
});
test('stale revision requires reload and cannot silently reuse an answer for a newer question',async()=>{
 const s=server(),storage=memory(),sent=[];
 const client=makeSalesChatClient({storage,locks:locks(),uuid:randomUUID,solvePuzzle:async()=> 'proof',fetchImpl:async(url,options)=>{
   if(url==='/api/salesbot'){sent.push(JSON.parse(options.body));return response({ok:false,error:'Reload before answering the current question.'},409);}return s.fetch(url,options);
 }});
 await client.initialize();await assert.rejects(client.send('Alice'),/Reload/);await assert.rejects(client.send('Alice'),/Reload/);
 assert.equal(sent[0].revision,sent[1].revision);client.close();
});
