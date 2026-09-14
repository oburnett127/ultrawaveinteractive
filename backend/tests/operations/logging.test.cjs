const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { safeRecord } = require('../../lib/logger.cjs');
const { makeInstrumentation } = require('../../middleware/slowRequestLogger.cjs');
test('classified structured metadata only; malformed objects and secrets do not escape', () => {
  const secret = 'sensitive-secret';
  const data = Object.fromEntries(['password','otp','token','sourceId','cookie','authorization','prompt','payload','error','message','stack','email'].map(k => [k, secret]));
  data.operation = 'payment'; data.statusCode = 503; data.nested = data;
  const record = safeRecord('Failure', data);
  assert.deepEqual(record, { message: 'Failure', operation: 'payment', statusCode: 503 });
  assert.doesNotThrow(() => safeRecord('Failure', new Proxy({}, { getOwnPropertyDescriptor() { throw Error(secret); } })));
  assert.ok(!JSON.stringify(safeRecord('user@example.test mysql://user:secret@host')).includes('secret'));
  assert.deepEqual(safeRecord('Provider failed', {locations:['payment.cjs:10:2','secret provider response',{}]}).locations, ['payment.cjs:10:2']);
});
test('instrumentation before routes records completion, slow/error categories, safe IDs and normalized paths', async t => {
  const rows = [], log = Object.fromEntries(['info','warn','error'].map(level => [level, (message, fields) => rows.push({ level, ...fields })]));
  const app = express(); app.use(makeInstrumentation({ log, slowMs: 15 }));
  app.get('/fast/:token', (req, res) => res.json({ id: req.id }));
  app.get('/slow', async (req, res) => { await new Promise(r => setTimeout(r, 30)); res.end(); });
  app.get('/error', (req, res) => res.status(503).end());
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(base+'/fast/secret?token=secret', { headers: { 'X-Request-ID': 'attacker'.repeat(200) } });
  assert.equal(response.headers.get('x-request-id'), (await response.json()).id);
  const inbound = '11111111-1111-4111-8111-111111111111';
  const supplied = await fetch(base+'/fast/secret', { headers: { 'X-Request-ID': inbound } });
  assert.notEqual(supplied.headers.get('x-request-id'), inbound);
  await supplied.json();
  await fetch(base+'/slow'); await fetch(base+'/error');
  assert.deepEqual(rows.map(r => r.category), ['complete','complete','slow','failed']);
  assert.ok(rows.every(r => /^[0-9a-f-]{36}$/.test(r.requestId)));
  assert.equal(rows[0].path, '/fast/:token'); assert.ok(!JSON.stringify(rows).includes('secret'));
});
test('closed responses emit one aborted record and never log credentials', async () => {
  const { EventEmitter }=require('node:events');const rows=[];
  const res=new EventEmitter();Object.assign(res,{setHeader(){},statusCode:200,writableFinished:false});
  const req={method:'GET',headers:{authorization:'secret'},route:{path:'/:token'},baseUrl:'/reset-password'};
  makeInstrumentation({log:{warn:(_message,fields)=>rows.push(fields)}})(req,res,()=>{});
  res.emit('close');res.emit('finish');assert.equal(rows.length,1);assert.equal(rows[0].category,'aborted');assert.equal(rows[0].path,'/reset-password/:token');assert.ok(!JSON.stringify(rows).includes('secret'));
});
test('async request context correlates handler errors without mixing concurrent requests',async()=>{
  const logger=require('../../lib/logger.cjs');
  const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
  const records=await Promise.all(ids.map(id=>logger.withRequest(id,async()=>{await new Promise(r=>setTimeout(r,5));return logger.safeRecord('Handler unavailable',{category:'dependency_failure'});})));
  assert.deepEqual(records.map(r=>r.requestId),ids);assert.equal(logger.safeRecord('Worker event').requestId,undefined);
});
