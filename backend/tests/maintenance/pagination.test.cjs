const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const vm = require('node:vm');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { parsePagination, cacheKey, firstPageKeys } = require('../../lib/blogPagination.cjs');

function loadRoute(db, redisProvider) {
  const file = require.resolve('../../routes/list.route.cjs'), local = createRequire(file), module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { module, require: name => {
    if (name === '../lib/prisma.cjs') return db;
    if (name === '../lib/redis.cjs') return { getRedis: redisProvider };
    return local(name);
  } });
  return module.exports;
}
const invalid = ['', '0', '-1', '1.5', 'garbage', '1e2', ' 7', '7 ', '+7', '07', '0x7', '7\n', '201', '9007199254740993', [], ['7'], {}, { value: '7' }, true, false, null, 7];
for (const [index, value] of invalid.entries()) test(`limit rejects malformed or out-of-range input ${index}`, () => assert.equal(parsePagination({ limit: value }), null));
for (const [index, value] of invalid.filter(value => value !== '0' && value !== '201').concat('10001').entries()) test(`offset rejects malformed or out-of-range input ${index}`, () => assert.equal(parsePagination({ offset: value }), null));
test('defaults, valid boundaries and normalized first-page keys are bounded', () => {
  assert.deepEqual(parsePagination({}), { limit: 20, offset: 0 });
  for (const limit of [1, 7, 20, 200]) for (const offset of [0, 15, 10000]) assert.deepEqual(parsePagination({ limit: String(limit), offset: String(offset) }), { limit, offset });
  assert.equal(cacheKey(parsePagination({})), cacheKey(parsePagination({ limit: '20', offset: '0' })));
  assert.equal(cacheKey(parsePagination({ limit: '7' })), cacheKey(parsePagination({ limit: '7', offset: '0' })));
  assert.equal(cacheKey(parsePagination({ offset: '1' })), null);
  assert.equal(new Set(firstPageKeys).size, 200);
});

for (const parser of ['simple', 'extended']) test(`actual HTTP pagination with ${parser} query parsing bounds Prisma and cache access`, async t => {
  const queries = [], gets = [], sets = [];
  let mode = 'online';
  const store = new Map();
  const app = express(); app.set('query parser', parser);
  app.use('/api/blog/list', loadRoute({ blogPost: { findMany: async query => { queries.push(query); return [{ id: 'synthetic', title: 'Title' }]; } } }, async () => {
    if (mode === 'offline') throw Error('unavailable');
    return { get: async key => { gets.push(key); if (mode === 'readFailure') throw Error('unavailable'); return store.get(key); }, set: async (key, value, options) => { sets.push({ key, options }); if (mode === 'writeFailure') throw Error('unavailable'); store.set(key, value); } };
  }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => server.close());
  const request = query => fetch(`http://127.0.0.1:${server.address().port}/api/blog/list${query}`);
  for (const [query, take, skip] of [['', 20, 0], ['?limit=7', 7, 0], ['?limit=200&offset=10000', 200, 10000], ['?limit=1&offset=12', 1, 12]]) {
    const response = await request(query); assert.equal(response.status, 200); assert.equal((await response.json()).posts.length, 1);
    const actual = queries.at(-1); assert.equal(actual.take, take); assert.equal(actual.skip, skip);
    assert.equal(JSON.stringify(actual.orderBy), JSON.stringify([{ createdAt: 'desc' }, { id: 'desc' }]));
  }
  const before = queries.length;
  assert.equal((await request('?limit=20&offset=0')).status, 200);
  assert.equal((await request('?limit=7&offset=0')).status, 200);
  assert.equal(queries.length, before);
  assert.deepEqual(gets, ['blog:list:20:0', 'blog:list:7:0', 'blog:list:20:0', 'blog:list:7:0']);
  assert.ok(sets.every(({ options }) => options.EX === 60));
  for (const name of ['limit', 'offset']) for (const value of ['-1', '1.5', 'abc', '1e2', '%207', '7%20', '01', '99999999999', '', 'null', 'true']) assert.equal((await request(`?${name}=${value}`)).status, 400);
  for (const query of ['?limit=0', '?limit=201', '?offset=10001', '?limit=7&limit=8', '?offset=0&offset=1']) assert.equal((await request(query)).status, 400);
  // Reject bracket syntax with both supported Express query parser shapes.
  for (const query of ['?limit[]=7', '?limit[x]=7', '?offset[]=2', '?offset[x]=2']) {
    const response = await request(query); assert.equal(response.status, 400);
  }
  assert.equal(queries.length, before, 'invalid input never executes a database query');
  for (const failure of ['offline', 'readFailure', 'writeFailure']) {
    mode = failure; store.clear(); const count = queries.length;
    assert.equal((await request('?limit=7')).status, 200); assert.equal(queries.length, count + 1);
    assert.equal(queries.at(-1).take, 7);
  }
});
