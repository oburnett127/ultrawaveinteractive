const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { createClient } = require('redis');
const express = require('express');
const { JSDOM } = require('jsdom');
const { makeBlogWrites, BlogConflict } = require('../../lib/blogWrites.cjs');
const { makeReadiness } = require('../../lib/operations.cjs');
const url = process.env.OPERATIONS_TEST_DATABASE_URL;
if (!url) test('publishing requires explicit disposable MySQL and Redis', { skip: true }, () => {});
else test('real MySQL publishing, optional cache outage, sitemap freshness and real readiness', async t => {
  const parsed = new URL(url);
  assert.equal(parsed.pathname, '/operations_test'); assert.equal(parsed.hostname, 'localhost');
  assert.equal(parsed.searchParams.get('socket'), '/tmp/commit4-mysql/mysql.sock');
  assert.equal(process.env.SECURITY_TEST_REDIS_SOCKET, '/tmp/commit3-security/redis.sock');
  const db = new PrismaClient({ datasourceUrl: url }); t.after(() => db.$disconnect());
  await db.blogCreateOperation.deleteMany(); await db.blogPost.deleteMany();
  const redis = createClient({ socket: { path: process.env.SECURITY_TEST_REDIS_SOCKET, reconnectStrategy: false } }); redis.on('error', () => {}); await redis.connect(); t.after(() => redis.destroy());
  const readiness = makeReadiness({ state: { started: true }, mysql: () => db.$queryRaw`SELECT 1`, redis: async () => redis });
  assert.equal((await readiness()).status, 'ready');
  // Replace only infrastructure boundaries; exercise actual routers and MySQL writes.
  const cache = require.cache;
  const replace = (path, exports) => { const id = require.resolve(path); const prior = cache[id]; cache[id] = { id, filename: id, loaded: true, exports }; t.after(() => { if (prior) cache[id] = prior; else delete cache[id]; }); };
  replace('../../lib/prisma.cjs', db);
  let cacheFailures = 0, cacheMode = 'offline';
  replace('../../lib/redis.cjs', { getRedis: async () => {
    if (cacheMode === 'offline') { cacheFailures++; throw Error('synthetic cache failure'); }
    return { get: key => redis.get(key), set: (...args) => redis.set(...args), del: key => {
      if (cacheMode === 'invalidationFailure') throw Error('synthetic invalidation failure');
      return redis.del(key);
    } };
  } });
  replace('../../guards/requireOtpVerified.cjs', { requireAuth: (req, res, next) => { req.auth = { userId: 7, isAdmin: true }; next(); } });
  const app = express(); app.use(express.json());
  app.use('/api/blog/create', require('../../routes/blogCreate.route.cjs'));
  app.use('/api/blog/list', require('../../routes/list.route.cjs'));
  app.use('/api/blog', require('../../routes/blogAdmin.route.cjs'));
  app.use(require('../../routes/sitemap.route.cjs'));
  process.env.FRONTEND_URL = 'https://ultrawaveinteractive.com';
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, method, body) => fetch(base+path, { method, headers: { 'Content-Type':'application/json', Origin:'https://ultrawaveinteractive.com' }, body: body ? JSON.stringify(body) : undefined });
  const intent = { requestId: randomUUID(), title: 'Operations article', content: 'Original content' };
  const created = await request('/api/blog/create', 'POST', intent); assert.equal(created.status, 201); const post = (await created.json()).post;
  assert.ok(await db.blogPost.findUnique({ where: { id: post.id } }));
  const replay = await request('/api/blog/create', 'POST', intent); assert.equal(replay.status, 201); assert.deepEqual((await replay.json()).post, post);
  assert.equal(await db.blogPost.count(), 1);
  const mismatch = await request('/api/blog/create', 'POST', { ...intent, content: 'Different' }); assert.equal(mismatch.status, 409);
  const xml = async () => { const response = await fetch(base+'/sitemap.xml'); assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /application\/xml/); assert.equal(response.headers.get('cache-control'), 'no-store'); return response.text(); };
  assert.ok((await xml()).includes('/blog/'+post.slug));
  const edits = await Promise.all(['winner one','winner two'].map(title => request('/api/blog/'+post.id, 'PUT', { title, content:'Changed', version:0 })));
  assert.deepEqual(edits.map(r => r.status).sort(), [200,409]);
  const updated = await db.blogPost.findUnique({ where: { id:post.id } }); assert.equal(updated.version, 1);
  const stale = await request('/api/blog/'+post.id, 'PUT', { title:'stale', content:'bad', version:0 }); assert.equal(stale.status,409);
  const list = await fetch(base+'/api/blog/list'); assert.equal(list.status,200); assert.equal((await list.json()).posts[0].title, updated.title);
  const deleted = await request('/api/blog/'+post.id, 'DELETE'); assert.equal(deleted.status,200); assert.equal(await db.blogPost.count(),0);
  assert.ok(!(await xml()).includes('/blog/'+updated.slug));
  // Retry never resurrects deleted content: immutable original logical result survives.
  assert.deepEqual((await (await request('/api/blog/create','POST',intent)).json()).post,post); assert.equal(await db.blogPost.count(),0);
  assert.ok(cacheFailures >= 4);
  const { renderSitemap, escapeXml } = require('../../routes/sitemap.route.cjs');
  const document = new JSDOM(renderSitemap('https://example.test', [{slug:'special&<"\'',updatedAt:new Date()}]), {contentType:'application/xml'}).window.document;
  assert.equal(document.querySelector('parsererror'),null); assert.ok(document.querySelectorAll('url').length > 10);
  assert.equal(escapeXml('&<>"\''),'&amp;&lt;&gt;&quot;&apos;');
  const writes = makeBlogWrites(db), input = { authorId:'7',requestId:randomUUID(),title:'atomic',content:'content',slug:'atomic' };
  const results = await Promise.all(Array.from({length:5},()=>writes.create(input))); assert.ok(results.every(r=>r.id===results[0].id));
  await assert.rejects(writes.update(results[0].id,99,{title:'stale'}),BlogConflict);

  await t.test('real list cache invalidation and expiry bound stale committed create/edit/delete state', async () => {
    cacheMode = 'online';
    const key = 'blog:list:200:0';
    await redis.del(key);
    t.after(() => redis.isOpen ? redis.del(key) : undefined);
    const listPosts = async () => (await (await fetch(base+'/api/blog/list')).json()).posts;
    let cacheSlug = 'cache-article';
    for (const operation of ['create', 'edit', 'delete']) {
      const before = await listPosts();
      assert.ok((await redis.ttl(key)) > 0 && (await redis.ttl(key)) <= 60);
      cacheMode = 'invalidationFailure';
      let result;
      if (operation === 'create') result = await request('/api/blog/create', 'POST', {requestId:randomUUID(),title:'Cache article',content:'Content'});
      else {
        const current = await db.blogPost.findUnique({where:{slug:cacheSlug}});
        result = await request('/api/blog/'+current.id, operation === 'edit' ? 'PUT' : 'DELETE', operation === 'edit' ? {title:'Cache edited',content:'Updated',version:current.version} : undefined);
        if (operation === 'edit') cacheSlug = 'cache-edited';
      }
      assert.equal(result.status, operation === 'create' ? 201 : 200);
      assert.deepEqual(await listPosts(), before);
      // The application installed a <=60s TTL. Advance this disposable key's
      // expiry to exercise refresh without making the suite sleep a full minute.
      await redis.pExpire(key, 1);
      await new Promise(resolve => setTimeout(resolve, 10));
      const refreshed = await listPosts();
      const authoritative = await db.blogPost.findUnique({where:{slug:cacheSlug}});
      assert.equal(refreshed.some(post => post.slug === cacheSlug), authoritative !== null);
      if (operation !== 'create') assert.equal(refreshed.some(post => post.slug === 'cache-article'), false);
      if (operation === 'edit') assert.equal(authoritative.content, 'Updated');
      cacheMode = 'online';
    }
    const fresh = await request('/api/blog/create', 'POST', {requestId:randomUUID(),title:'Invalidation article',content:'Content'});
    assert.equal(fresh.status,201);assert.equal(await redis.exists(key),0);
  });

  await t.test('real MySQL stalled query fails readiness within its caller deadline', async () => {
    const started = Date.now();
    const check = makeReadiness({state:{started:true},mysql:()=>db.$queryRaw`SELECT SLEEP(0.1)`,redis:async()=>redis,timeoutMs:20});
    assert.equal((await check()).status,'unavailable');
    assert.ok(Date.now()-started < 500);
    // The engine query completes independently; leave no query running at teardown.
    await new Promise(resolve=>setTimeout(resolve,120));
  });
});
