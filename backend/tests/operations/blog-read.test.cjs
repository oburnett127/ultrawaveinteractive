const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const express = require('express');

function route(file, prisma, logs) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve(file), 'utf8'), { module, exports: module.exports, process: { env: { NODE_ENV: 'production' } }, require(name) {
    if (name === '../lib/prisma.cjs') return prisma;
    if (name === '../lib/redis.cjs') return { getRedis: async () => { throw Error('offline'); } };
    if (name === '../lib/logger.cjs') return { warn() {}, error: (message, metadata) => logs.push({ message, ...metadata }) };
    if (name === '../lib/asyncHandler.cjs') return fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
    if (name === '../lib/blogPagination.cjs') return require('../../lib/blogPagination.cjs');
    if (name === 'express') return express;
    throw Error(`Unexpected dependency: ${name}`);
  } });
  return module.exports;
}
test('public post endpoint uses a unique lookup, returns genuine 404 and sanitized database failures', async t => {
  const logs = [], queries = [];
  let result = { id: '1', title: 'Title', slug: 'hello', content: '<p>Body</p>' }, failure;
  const prisma = { blogPost: { findUnique: async query => { queries.push(query); if (failure) throw failure; return result; } } };
  const app = express(); app.use('/api/blog', route('../../routes/blog.route.cjs', prisma, logs));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => server.close());
  const get = slug => fetch(`http://127.0.0.1:${server.address().port}/api/blog/${slug}`);
  let res = await get('hello'); assert.equal(res.status, 200); assert.deepEqual(await res.json(), result);
  assert.equal(queries[0].where.slug, 'hello'); assert.equal(queries[0].select.content, true);
  result = null; assert.equal((await get('missing')).status, 404);
  const before = queries.length; assert.equal((await get('invalid!')).status, 400); assert.equal(queries.length, before);
  for (const [code, status] of [['P2023',400],['P1001',500]]) {
    failure = Object.assign(Error('mysql://credentials@internal/private'), { code });
    res = await get('hello'); assert.equal(res.status, status);
    assert.deepEqual(await res.json(), { error: status === 400 ? 'Invalid query parameter format.' : 'Internal server error.' });
    assert.equal(logs.at(-1).statusCode, status); assert.equal(logs.at(-1).errorCode, code);
  }
  assert.doesNotMatch(JSON.stringify(logs), /credentials|internal|private|stack/i);
});
test('public list DB failure returns 500 and classified diagnostics rather than an empty success', async t => {
  const logs = [];
  const app = express(); app.use('/api/blog/list', route('../../routes/list.route.cjs', { blogPost: { findMany: async () => { throw Object.assign(Error('private query'), { code: 'P1001' }); } } }, logs));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/blog/list?limit=200`);
  assert.equal(res.status, 500); assert.deepEqual(await res.json(), { error: 'Failed to load blog posts.' });
  assert.equal(logs[0].category, 'blog_api_failure'); assert.equal(logs[0].errorCode, 'P1001');
  assert.doesNotMatch(JSON.stringify(logs), /private query/);
});
