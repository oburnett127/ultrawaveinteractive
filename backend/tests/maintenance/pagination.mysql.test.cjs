const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { createClient } = require('redis');
const express = require('express');
const { firstPageKeys } = require('../../lib/blogPagination.cjs');
const url = process.env.OPERATIONS_TEST_DATABASE_URL;
if (!url) test('maintenance publishing requires disposable MySQL and Redis', { skip: true }, () => {});
else test('real pagination and all first-page variants retain committed-write invalidation and TTL behavior', async t => {
  const parsed = new URL(url);
  assert.equal(parsed.hostname, 'localhost'); assert.equal(parsed.pathname, '/operations_test');
  assert.equal(parsed.searchParams.get('socket'), '/tmp/commit4-mysql/mysql.sock');
  assert.equal(process.env.SECURITY_TEST_REDIS_SOCKET, '/tmp/commit3-security/redis.sock');
  const db = new PrismaClient({ datasourceUrl: url });
  const redis = createClient({ socket: { path: process.env.SECURITY_TEST_REDIS_SOCKET, reconnectStrategy: false } });
  redis.on('error', () => {}); await redis.connect();
  t.after(async () => { await redis.del(firstPageKeys); redis.destroy(); await db.$disconnect(); });
  // The explicit disposable schema is shared with the sequential operations suite.
  await db.blogCreateOperation.deleteMany(); await db.blogPost.deleteMany(); await redis.del(firstPageKeys);
  const date = new Date('2026-01-01T00:00:00Z');
  const posts = Array.from({ length: 30 }, (_, i) => ({ id: `maintenance-${String(i).padStart(2, '0')}`, slug: `maintenance-${i}`, title: `Post ${i}`, content: 'Synthetic content', authorId: '7', createdAt: date }));
  await db.blogPost.createMany({ data: posts });
  const replace = (file, exports) => { const id = require.resolve(file), prior = require.cache[id]; require.cache[id] = { id, filename: id, loaded: true, exports }; t.after(() => { if (prior) require.cache[id] = prior; else delete require.cache[id]; }); };
  let offline = false, invalidationFailure = false;
  replace('../../lib/prisma.cjs', db);
  replace('../../lib/redis.cjs', { getRedis: async () => {
    if (offline) throw Error('synthetic cache unavailable');
    return { get: key => redis.get(key), set: (...args) => redis.set(...args), del: keys => { if (invalidationFailure) throw Error('synthetic invalidation failure'); return redis.del(keys); } };
  } });
  replace('../../guards/requireOtpVerified.cjs', { requireAuth: (req, res, next) => { req.auth = { userId: 7, isAdmin: true }; next(); } });
  const app = express(); app.use(require('../../lib/browserSecurity.cjs').makeBrowserSecurity({NODE_ENV:'production',FRONTEND_URL:'https://ultrawaveinteractive.com'}).csrf); app.use(express.json());
  app.use('/api/blog/list', require('../../routes/list.route.cjs'));
  app.use('/api/blog/create', require('../../routes/blogCreate.route.cjs'));
  app.use('/api/blog', require('../../routes/blogAdmin.route.cjs'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const list = async query => { const res = await fetch(base + '/api/blog/list' + query); assert.equal(res.status, 200); return (await res.json()).posts; };
  assert.equal((await list('')).length, 20);
  const first = await list('?limit=7'); assert.deepEqual(first.map(p => p.id), posts.slice().reverse().slice(0, 7).map(p => p.id));
  const second = await list('?limit=7&offset=7'); assert.deepEqual(second.map(p => p.id), posts.slice().reverse().slice(7, 14).map(p => p.id));
  assert.equal((await list('?limit=200')).length, 30);
  assert.deepEqual(await list('?limit=200&offset=10000'), []);
  assert.deepEqual((await redis.keys('blog:list:*')).sort(), ['blog:list:200:0', 'blog:list:20:0', 'blog:list:7:0'].sort());
  assert.deepEqual(await list('?limit=7&offset=0'), first);
  for (const key of ['blog:list:7:0', 'blog:list:20:0', 'blog:list:200:0']) assert.ok((await redis.ttl(key)) > 0 && (await redis.ttl(key)) <= 60);
  for (const operation of ['create', 'edit', 'delete']) {
    // Populate every allowed variant and prove each write clears the entire set.
    for (const key of firstPageKeys) await redis.set(key, JSON.stringify({ posts: [] }), { EX: 60 });
    let target = posts[0];
    if (operation !== 'create') target = await db.blogPost.findUnique({ where: { id: target.id } });
    const prior = await db.blogPost.findMany({orderBy:{id:'asc'}});
    const hostile = await fetch(base + (operation === 'create' ? '/api/blog/create' : '/api/blog/' + target.id), {
      method: operation === 'create' ? 'POST' : operation === 'edit' ? 'PUT' : 'DELETE',
      headers: {'content-type':'application/json',Origin:'https://hostile.example'},
      body: operation === 'delete' ? undefined : JSON.stringify({requestId:randomUUID(),title:'Hostile',content:'Content',version:target.version}),
    });
    assert.equal(hostile.status,403); assert.deepEqual(await db.blogPost.findMany({orderBy:{id:'asc'}}),prior);
    for (const key of firstPageKeys) assert.ok(await redis.exists(key));
    const res = await fetch(base + (operation === 'create' ? '/api/blog/create' : '/api/blog/' + target.id), {
      method: operation === 'create' ? 'POST' : operation === 'edit' ? 'PUT' : 'DELETE',
      headers: { 'content-type': 'application/json', origin: 'https://ultrawaveinteractive.com' },
      body: operation === 'delete' ? undefined : JSON.stringify({ requestId: randomUUID(), title: `Maintenance ${operation}`, content: 'Content', version: target.version }),
    });
    assert.equal(res.status, operation === 'create' ? 201 : 200);
    assert.equal(await redis.exists(firstPageKeys), 0);
  }
  const cached = await list('?limit=7');
  invalidationFailure = true;
  const deleted = await fetch(base + '/api/blog/' + cached[0].id, { method: 'DELETE', headers: {Origin:'https://ultrawaveinteractive.com'} });
  assert.equal(deleted.status, 200);
  assert.deepEqual(await list('?limit=7'), cached);
  await redis.pExpire('blog:list:7:0', 1); await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(!(await list('?limit=7')).some(post => post.id === cached[0].id));
  offline = true;
  assert.equal((await list('?limit=7')).length, 7);
  assert.deepEqual((await list('?limit=7&offset=7')).map(p => p.id), (await db.blogPost.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 7, skip: 7 })).map(p => p.id));
});
