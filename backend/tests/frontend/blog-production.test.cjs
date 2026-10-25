// Real Next production build/server with synthetic data only. No production services.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const frontend = path.resolve(__dirname, '../../../frontend');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const post = { id: 'synthetic-post', slug: 'production-cache-test', title: 'Synthetic production article', content: '<p>Production cache content</p>', createdAt: '2026-01-01T00:00:00Z' };
const listen = server => new Promise(resolve => server.listen(0, '0.0.0.0', resolve));

test('offline production build and runtime validated blog cache lifecycle', { timeout: 240000 }, async t => {
  const host = Object.values(os.networkInterfaces()).flat().find(a => a.family === 'IPv4' && !a.internal)?.address;
  assert.ok(host, 'private interface required by production origin validation');
  const reservation = http.createServer();
  await listen(reservation);
  const backendPort = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve)); // Nothing listens during the build.
  const env = { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', BACKEND_INTERNAL_URL: `http://${host}:${backendPort}`, NEXT_PUBLIC_SITE_URL: 'https://example.test', NEXT_PUBLIC_RECAPTCHA_SITE_KEY: 'synthetic', NEXT_PUBLIC_SQUARE_APPLICATION_ID: 'synthetic', NEXT_PUBLIC_SQUARE_LOCATION_ID: 'synthetic' };
  const build = spawn(process.execPath, ['scripts/build.cjs'], { cwd: frontend, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let buildOutput = '';
  build.stdout.on('data', b => { buildOutput += b; });
  build.stderr.on('data', b => { buildOutput += b; });
  assert.equal((await once(build, 'exit'))[0], 0, buildOutput);
  assert.doesNotMatch(buildOutput, /blog_retrieval_failed/);
  const manifest = JSON.parse(fs.readFileSync(path.join(frontend, '.next/prerender-manifest.json')));
  assert.ok(!Object.keys(manifest.routes).some(route => route === '/blog' || route.startsWith('/blog/')));

  let mode = 'healthy';
  const counts = new Map();
  const api = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://fixture.test').pathname;
    counts.set(pathname, (counts.get(pathname) || 0) + 1);
    if (mode === 'failure' || pathname.endsWith('/cold-failure')) { res.writeHead(503); res.end(); return; }
    if (pathname === '/api/blog/list') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ posts: [post] })); return; }
    if (mode === 'deleted' || !pathname.endsWith('/' + post.slug)) { res.writeHead(404); res.end(); return; }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ post }));
  });
  await new Promise(resolve => api.listen(backendPort, '0.0.0.0', resolve));
  t.after(() => new Promise(resolve => api.close(resolve)));
  const portReservation = http.createServer();
  await listen(portReservation);
  const port = portReservation.address().port;
  await new Promise(resolve => portReservation.close(resolve));
  const next = spawn(process.execPath, [require.resolve('next/dist/bin/next', { paths: [frontend] }), 'start', '-p', String(port)], { cwd: frontend, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  next.stdout.on('data', b => { output += b; }); next.stderr.on('data', b => { output += b; });
  t.after(async () => { next.kill(); await once(next, 'exit'); });
  const request = async (route, userAgent = 'Twitterbot') => {
    // HTML-limited bot makes metadata blocking: missing posts must have HTTP 404.
    const res = await fetch(`http://127.0.0.1:${port}${route}`, { headers: { 'user-agent': userAgent } });
    return { status: res.status, html: await res.text(), cacheControl: res.headers.get('cache-control') };
  };
  for (let n = 0; !output.includes('Ready') && n < 200; n++) await pause(100);
  assert.match(output, /Ready/);
  mode = 'failure';
  for (let n = 0; n < 2; n++) {
    const before = counts.get('/api/blog/list') || 0;
    const failed = await request('/blog');
    assert.equal(failed.status, 500);
    assert.match(failed.cacheControl, /no-store|private/);
    assert.ok(counts.get('/api/blog/list') > before);
  }
  mode = 'healthy';
  counts.clear();
  const list = await request('/blog');
  assert.equal(list.status, 200); assert.match(list.html, /Synthetic production article/);
  assert.match(list.html, /https:\/\/ultrawaveinteractive.com\/blog/);
  const article = await request(`/blog/${post.slug}`);
  assert.equal(article.status, 200);
  assert.match(article.html, /Production cache content/);
  assert.match(article.html, /application\/ld\+json/);
  assert.match(article.html, /property="og:type" content="article"/);
  assert.match(article.html, /rel="canonical" href="https:\/\/example.test\/blog\/production-cache-test"/);
  assert.match(article.cacheControl, /no-store|private/);
  for (let n = 0; n < 2; n++) { await request('/blog'); await request(`/blog/${post.slug}`); }
  assert.equal(counts.get('/api/blog/list'), 1);
  assert.equal(counts.get(`/api/blog/${post.slug}`), 1, 'metadata/page and repeated requests share validated data');
  for (let n = 0; n < 2; n++) {
    const before = counts.get('/api/blog/cold-failure') || 0;
    assert.equal((await request('/blog/cold-failure')).status, 500);
    assert.ok(counts.get('/api/blog/cold-failure') > before, 'uncached errors must be retried');
  }
  mode = 'failure';
  await pause(61000); // Exercise the real, unchanged 60-second Next Data Cache TTL.
  assert.equal((await request('/blog')).status, 200);
  assert.match((await request(`/blog/${post.slug}`)).html, /Production cache content/);
  for (let n = 0; n < 100 && ((counts.get('/api/blog/list') || 0) < 2 || (counts.get(`/api/blog/${post.slug}`) || 0) < 2); n++) await pause(100);
  assert.ok(counts.get('/api/blog/list') >= 2);
  assert.ok(counts.get(`/api/blog/${post.slug}`) >= 2);
  await pause(300);
  assert.match((await request('/blog')).html, /Synthetic production article/);
  assert.match((await request(`/blog/${post.slug}`)).html, /Production cache content/);
  await pause(300);
  mode = 'deleted';
  let deleted;
  for (let n = 0; n < 100; n++) {
    deleted = await request(`/blog/${post.slug}`);
    if (deleted.status === 404) break;
    await pause(100);
  }
  assert.equal(deleted.status, 404, 'successful 404 refresh replaces stale post with a tombstone');
  assert.equal((await request(`/blog/${post.slug}`, 'Mozilla/5.0')).status, 404);
  assert.equal((await request('/blog/never-existed', 'Mozilla/5.0')).status, 404);
  const before = counts.get(`/api/blog/${post.slug}`);
  assert.equal((await request(`/blog/${post.slug}`)).status, 404);
  assert.equal(counts.get(`/api/blog/${post.slug}`), before, '404 tombstone is cached');
});
