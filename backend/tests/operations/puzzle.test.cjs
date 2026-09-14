const test = require('node:test');
const assert = require('node:assert/strict');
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
  const promise = solvePuzzle('seed', { signal: controller.signal, timeoutMs: 15, WorkerImpl: FakeWorker });
  if (mode === 'abort') controller.abort();
  if (mode === 'success') assert.equal(await promise, 'proof'); else await assert.rejects(promise, /Chat initialization/);
  assert.equal(worker.terminated, 1); assert.equal(worker.onmessage, null);
});
test('chat disposal cancels initialization and terminates its pending puzzle worker',async()=>{
  const {makeSalesChatClient}=require('../../../frontend/lib/salesChatClient.cjs');let worker;
  class FakeWorker{constructor(){worker=this;}postMessage(){}terminate(){this.terminated=true;}}
  const client=makeSalesChatClient({storage:{getItem:()=>null},uuid:()=> 'challenge',fetchImpl:()=>{throw Error('Must not send initialization after disposal');},solvePuzzle:(seed,options)=>solvePuzzle(seed,{...options,WorkerImpl:FakeWorker})});
  const pending=client.initialize();client.close();await assert.rejects(pending,/cancelled/);assert.equal(worker.terminated,true);
});
