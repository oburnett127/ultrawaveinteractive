const test = require('node:test');
const assert = require('node:assert/strict');
const { createBlogReader } = require('../../../frontend/lib/blogData.cjs');
const env = { NODE_ENV: 'production', BACKEND_INTERNAL_URL: 'http://backend.test:8080', NEXT_PUBLIC_SITE_URL: 'https://example.test', NEXT_PUBLIC_RECAPTCHA_SITE_KEY: 'synthetic', NEXT_PUBLIC_SQUARE_APPLICATION_ID: 'synthetic', NEXT_PUBLIC_SQUARE_LOCATION_ID: 'synthetic' };
const post = { id: '1', slug: 'hello', title: 'Hello', content: '<p>Content</p>', createdAt: '2026-01-01T00:00:00Z' };
function setup(fetchImpl, extra = {}) {
  const logs = [], keys = [];
  const reader = createBlogReader({ env, fetchImpl, log: line => logs.push(JSON.parse(line)), cache(fn, key, options) {
    keys.push({ key, options }); return fn;
  }, ...extra });
  return { ...reader, logs, keys };
}
test('list, post, wrapped post, and empty list are valid; both use the validated origin and validated-value caching', async () => {
  for (const [value, method, path] of [[{ posts: [post] }, 'getBlogList', '/api/blog/list?limit=200'], [post, 'getBlogPost', '/api/blog/hello'], [{ post }, 'getBlogPost', '/api/blog/hello'], [{ posts: [] }, 'getBlogList', '/api/blog/list?limit=200']]) {
    const reader = setup(async (url, options) => {
      assert.equal(url, env.BACKEND_INTERNAL_URL + path);
      assert.equal(options.cache, 'no-store'); assert.ok(options.signal instanceof AbortSignal);
      return Response.json(value);
    });
    assert.deepEqual(await reader[method]('hello'), method === 'getBlogList' ? value.posts : post);
    assert.deepEqual(reader.logs, []);
    assert.ok(reader.keys.every(({ key, options }) => key.includes(env.BACKEND_INTERNAL_URL) && options.revalidate === 60));
  }
});
for (const [status, category] of [[404,'not_found'],[401,'authorization'],[403,'authorization'],[429,'rate_limit'],[500,'upstream'],[502,'upstream'],[503,'upstream'],[504,'upstream'],[400,'http']]) {
  test(`HTTP ${status} is classified; only a missing individual post is an expected lookup`, async () => {
    const reader = setup(async () => new Response('private backend details', { status, headers: { 'x-request-id': '12345678-1234-1234-1234-123456789abc' } }));
    await assert.rejects(reader.getBlogList(), e => e.status === status && e.category === category && !e.message.includes('private'));
    if (status === 404) assert.equal(await reader.getBlogPost('hello'), null);
    else await assert.rejects(reader.getBlogPost('hello'), e => e.status === status && e.category === category);
    assert.equal(reader.logs.length, status === 404 ? 1 : 2);
    assert.equal(reader.logs[0].requestId, '12345678-1234-1234-1234-123456789abc');
    assert.equal(reader.logs[0].route, '/blog');
  });
}
for (const [name, fetchImpl, category] of [
  ['network', async () => { throw Error('mysql://secret@internal/private'); }, 'network'],
  ['timeout', async () => { throw new DOMException('secret', 'TimeoutError'); }, 'timeout'],
  ['JSON', async () => new Response('<html>private proxy error</html>'), 'invalid_json'],
  ['missing posts', async () => Response.json({}), 'invalid_response'],
  ['null', async () => Response.json(null), 'invalid_response'],
  ['malformed posts', async () => Response.json({ posts: [{}] }), 'invalid_response'],
]) test(`${name} fails safely without normal successful fallback content`, async () => {
  const reader = setup(fetchImpl);
  await assert.rejects(reader.getBlogList(), e => e.category === category);
  assert.equal(reader.logs.length, 1);
  assert.equal(reader.logs[0].timeout, category === 'timeout');
  assert.doesNotMatch(JSON.stringify(reader.logs), /secret|internal|private|stack|cookie/i);
});
test('real deadline covers response headers and JSON body stalls', async () => {
  for (const body of [false,true]) {
    const reader = setup(async (_url, { signal }) => {
      const pending = () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted','AbortError')), { once: true }));
      return body ? { ok: true, status: 200, json: pending } : pending();
    }, { timeoutMs: 10 });
    await assert.rejects(reader.getBlogList(), e => e.category === 'timeout');
    assert.equal(reader.logs[0].timeout, true);
  }
});
test('invalid individual post fields reject rather than produce metadata, JSON-LD or false 404', async () => {
  for (const value of [null, {}, { ...post, content: null }, { ...post, createdAt: 'bad' }, { ...post, title: null }]) {
    await assert.rejects(setup(async () => Response.json(value)).getBlogPost('hello'), e => e.category === 'invalid_response' && e.status === 200);
  }
});
test('both readers reject missing or local production origins through centralized validation', () => {
  for (const origin of [undefined, 'http://localhost:8080']) assert.throws(() => setup(() => {}, { env: { ...env, BACKEND_INTERNAL_URL: origin } }), /BACKEND_INTERNAL_URL/);
});
