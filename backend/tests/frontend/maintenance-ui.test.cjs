const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/blog' });
global.window = dom.window; global.document = dom.window.document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { createRoot } = require('react-dom/client');
const frontend = path.resolve(__dirname, '../../../frontend');
const swc = require(require.resolve('next/dist/build/swc', { paths: [frontend] }));
test.before(() => swc.loadBindings());
test.after(() => dom.window.close());
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const env = { NODE_ENV: 'production', BACKEND_INTERNAL_URL: 'http://backend.test:8080', NEXT_PUBLIC_SITE_URL: 'https://www.example.test/', NEXT_PUBLIC_RECAPTCHA_SITE_KEY: 'synthetic', NEXT_PUBLIC_SQUARE_APPLICATION_ID: 'synthetic', NEXT_PUBLIC_SQUARE_LOCATION_ID: 'synthetic' };
async function load(file, { fetchImpl, router, overrides = {}, config = env } = {}) {
  const compiled = await swc.transform(fs.readFileSync(path.join(frontend, file), 'utf8'), { filename: file, jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' } });
  // Node's CommonJS resolver neither discovers nor compiles extensionless JSX.
  // Load real component dependencies through the same SWC/VM environment.
  const components = new Map();
  for (const [, name] of compiled.code.matchAll(/require\(["'](@\/[^"']+)["']\)/g)) {
    const relative = name.slice(2);
    const jsx = relative.endsWith('.jsx') ? relative : `${relative}.jsx`;
    if (fs.existsSync(path.join(frontend, jsx))) {
      components.set(name, await load(jsx, { fetchImpl, router, overrides, config }));
    }
  }
  const module = { exports: {} };
  vm.runInNewContext(compiled.code, { module, exports: module.exports, require: name => {
    if (name === 'next/cache') return { unstable_cache: fn => fn };
    if (name === 'next/navigation') return { useRouter: () => router, notFound() { throw Error('NEXT_NOT_FOUND'); } };
    if (name === 'next/link') return { __esModule: true, default: ({ children, ...props }) => React.createElement('a', props, children) };
    if (name.endsWith('.css')) return {};
    if (components.has(name)) return components.get(name);
    if (name.startsWith('@/')) return require(path.join(frontend, name.slice(2)));
    return require(name);
  }, fetch: fetchImpl, process: { env: config }, URL, AbortController, AbortSignal, setTimeout, clearTimeout,
  window, document, localStorage: window.localStorage, alert() {}, console, ...overrides });
  return module.exports;
}
async function mount(t, file, fetchImpl, props = {}, overrides) {
  const navigations = [];
  const component = await load(file, { fetchImpl, router: { push: url => navigations.push(url), back() {} }, overrides });
  const container = document.createElement('div'); document.body.append(container);
  const root = createRoot(container);
  await React.act(async () => root.render(React.createElement(component.default, props)));
  t.after(async () => { await React.act(async () => root.unmount()); container.remove(); });
  return { container, navigations };
}

test('delete stays put while pending and navigates to the existing blog index only after success', async t => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const page = await mount(t, 'components/DeleteBlogPostConfirm.jsx', async (url, options) => {
    if (options.method !== 'DELETE') return response({ id: 'post', title: 'Title', slug: 'title' });
    assert.equal(url, '/api/blog/post'); assert.equal(options.credentials, 'include'); return pending;
  }, { id: 'post' });
  await React.act(async () => page.container.querySelector('button').click());
  assert.deepEqual(page.navigations, []); assert.equal(page.container.querySelector('button').disabled, true);
  await React.act(async () => finish(response({ success: true })));
  assert.deepEqual(page.navigations, ['/blog']);
  assert.ok(fs.existsSync(path.join(frontend, 'app/blog/page.jsx')));
});
for (const failure of ['HTTP', 'network']) test(`delete ${failure} failure displays an error without navigating`, async t => {
  const page = await mount(t, 'components/DeleteBlogPostConfirm.jsx', async (_url, options) => {
    if (options.method !== 'DELETE') return response({ title: 'Title', slug: 'title' });
    if (failure === 'network') throw Error('Connection lost');
    return response({ message: 'Delete unavailable' }, 503);
  }, { id: 'post' });
  await React.act(async () => page.container.querySelector('button').click());
  assert.deepEqual(page.navigations, []);
  assert.match(page.container.textContent, failure === 'network' ? /Connection lost/ : /Delete unavailable/);
  assert.equal(page.container.querySelector('button').disabled, false);
});

test('metadata uses the validated site origin and encodes the authoritative post slug', async () => {
  const requests = [];
  const page = await load('app/blog/[slug]/page.jsx', { fetchImpl: async url => { requests.push(url); return response({ post: { id: 'post', createdAt: '2026-01-01T00:00:00Z', slug: 'café /?&#', title: 'Title', content: '<p>Description</p>' } }); } });
  const metadata = await page.generateMetadata({ params: Promise.resolve({ slug: 'requested café' }) });
  assert.deepEqual(requests, ['http://backend.test:8080/api/blog/requested%20caf%C3%A9']);
  assert.equal(metadata.alternates.canonical, 'https://www.example.test/blog/caf%C3%A9%20%2F%3F%26%23');
  assert.equal(metadata.openGraph.url, metadata.alternates.canonical);
  assert.equal(metadata.description, 'Description');
});
test('temporary metadata failure rejects rendering so ISR retains healthy metadata and content', async () => {
  const page = await load('app/blog/[slug]/page.jsx', { fetchImpl: async () => response({}, 503) });
  await assert.rejects(page.generateMetadata({ params: { slug: 'hello world%' } }), /Blog API unavailable/);
  await assert.rejects(page.default({ params: { slug: 'hello world%' } }), /Blog API unavailable/);
});
test('missing blog metadata and page both use existing not-found semantics', async () => {
  const page = await load('app/blog/[slug]/page.jsx', { fetchImpl: async () => response({}, 404) });
  await assert.rejects(page.generateMetadata({ params: { slug: 'missing' } }), /NEXT_NOT_FOUND/);
  await assert.rejects(page.default({ params: { slug: 'missing' } }), /NEXT_NOT_FOUND/);
});
test('blog module rejects missing or localhost production site configuration', async () => {
  for (const site of [undefined, 'http://localhost:3000']) await assert.rejects(load('app/blog/[slug]/page.jsx', { config: { ...env, NEXT_PUBLIC_SITE_URL: site } }), /NEXT_PUBLIC_SITE_URL/);
});
test('consent integration initializes with the actual privacy-policy route', async t => {
  let content;
  window.cookieconsent = { initialise: options => { content = options.content; } };
  t.after(() => delete window.cookieconsent);
  const callbacks = [];
  await mount(t, 'app/providers.jsx', undefined, { children: 'Content' }, { setTimeout: fn => { callbacks.push(fn); return 1; }, clearTimeout() {} });
  callbacks.forEach(fn => fn());
  assert.equal(content.href, '/privacy-policy');
  assert.ok(fs.existsSync(path.join(frontend, 'app/privacy-policy/page.jsx')));
});
test('recent posts requests seven while index and static generation retain 200-post coverage', async t => {
  const recent = [];
  await mount(t, 'components/RecentBlogPosts.jsx', async url => { recent.push(url); return response({ posts: [] }); });
  assert.deepEqual(recent, ['/api/blog/list?limit=7']);
  for (const [file, invoke] of [['app/blog/page.jsx', page => page.default()], ['app/blog/[slug]/page.jsx', page => page.generateStaticParams()]]) {
    const calls = [];
    const page = await load(file, { fetchImpl: async url => { calls.push(url); return response({ posts: [] }); } });
    await invoke(page);
    assert.deepEqual(calls, ['http://backend.test:8080/api/blog/list?limit=200']);
  }
});
