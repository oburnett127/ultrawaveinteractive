const test = require('node:test');
const assert = require('node:assert/strict');
const challenge={challengeId:'a'.repeat(64),seed:'b'.repeat(64),version:1,difficulty:12};
const { solvePuzzle } = require('../../../frontend/lib/solvePuzzle.js');
for (const mode of ['success','error','messageerror','timeout','abort']) test(`puzzle cleanup: ${mode}`, async () => {
  let worker;
  class FakeWorker {
    constructor() { worker = this; this.terminated = 0; }
    terminate() { this.terminated++; }
    postMessage() { queueMicrotask(() => {
      if (mode === 'success') this.onmessage({ data: 'proof' });
      if (mode === 'error') this.onerror();
      if (mode === 'messageerror') this.onmessageerror();
    }); }
  }
  const controller = new AbortController();
  const promise = solvePuzzle(challenge, { signal: controller.signal, timeoutMs: 15, WorkerImpl: FakeWorker });
  if (mode === 'abort') controller.abort();
  if (mode === 'success') assert.equal(await promise, 'proof'); else await assert.rejects(promise, /Chat initialization/);
  assert.equal(worker.terminated, 1); assert.equal(worker.onmessage, null);
});
test('chat disposal cancels initialization and terminates its pending puzzle worker',async()=>{
  const {makeSalesChatClient}=require('../../../frontend/lib/salesChatClient.cjs');let worker;
  class FakeWorker{constructor(){worker=this;}postMessage(){}terminate(){this.terminated=true;}}
  const client=makeSalesChatClient({storage:{getItem:()=>null},uuid:()=> 'challenge',fetchImpl:async()=>({ok:true,json:async()=>({ok:true,...challenge})}),solvePuzzle:(seed,options)=>solvePuzzle(seed,{...options,WorkerImpl:FakeWorker})});
  const pending=client.initialize();await new Promise(r=>setImmediate(r));client.close();await assert.rejects(pending,/cancelled/);assert.equal(worker.terminated,true);
});
