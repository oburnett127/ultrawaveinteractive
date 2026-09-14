const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', {url:'https://example.test/admin/blog/create'});
const { window } = dom;
const { document } = window;
global.window = window;
global.document = document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { createRoot } = require('react-dom/client');
const frontend = path.resolve(__dirname, '../../../frontend');
const swc = require(require.resolve('next/dist/build/swc', {paths:[frontend]}));
test.before(() => swc.loadBindings());
test.after(() => dom.window.close());
const response = (data, status = 200) => ({ok:status < 400, status, json:async () => data});
async function mount(t, component, fetchImpl, props = {}) {
  const source = fs.readFileSync(path.join(frontend, 'components', component+'.jsx'), 'utf8');
  const compiled = await swc.transform(source, {filename:component+'.jsx', jsc:{parser:{syntax:'ecmascript',jsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
  const module = {exports:{}}, navigations = [];
  vm.runInNewContext(compiled.code, {module,exports:module.exports,require(name) {
    if (name === 'next/navigation') return {useRouter:() => ({push:url => navigations.push(url),refresh() {}})};
    if (name === '@/components/Protected.jsx') return {default:({children}) => children,__esModule:true};
    if (name.endsWith('.css')) return {};
    return require(name);
  },window,document,sessionStorage:window.sessionStorage,crypto:{randomUUID},fetch:fetchImpl,AbortSignal,console:{error() {}}});
  const container = document.createElement('div');document.body.append(container);
  const root = createRoot(container);
  await React.act(async () => root.render(React.createElement(module.exports.default, props)));
  let unmounted = false;
  const unmount = async () => {if (unmounted) return;unmounted = true;await React.act(async () => root.unmount());container.remove();};
  t.after(unmount);
  return {container,navigations,unmount};
}
async function input(element, value) {
  await React.act(async () => {
    const prototype = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
    element.dispatchEvent(new window.Event('input', {bubbles:true}));
  });
}
const submit = container => React.act(async () => {container.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles:true,cancelable:true}));});
test('blog create retains its immutable intent after a lost response and replays it across reload', async t => {
  window.sessionStorage.clear();
  const bodies = [];
  const first = await mount(t, 'CreatePostClient', async (_url, options) => {bodies.push(JSON.parse(options.body));throw Error('Lost response');});
  await input(first.container.querySelector('input'), 'Original title');
  await input(first.container.querySelector('textarea'), 'Original content');
  await submit(first.container);
  assert.equal(first.navigations.length, 0);
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem('blog.create.intent')), bodies[0]);
  await input(first.container.querySelector('textarea'), 'Different content');
  await submit(first.container);
  assert.equal(bodies.length, 1);
  await first.unmount();
  const second = await mount(t, 'CreatePostClient', async (_url, options) => {bodies.push(JSON.parse(options.body));return response({post:{slug:'original-title'}},201);});
  assert.equal(second.container.querySelector('input').value, 'Original title');
  assert.equal(second.container.querySelector('textarea').value, 'Original content');
  await submit(second.container);
  assert.deepEqual(bodies[1], bodies[0]);
  assert.equal(window.sessionStorage.getItem('blog.create.intent'), null);
  assert.deepEqual(second.navigations, ['/blog/original-title']);
});
test('blog editor sends the loaded version and retains unsaved content on conflict', async t => {
  const bodies = [];
  const editor = await mount(t, 'EditBlogPostForm', async (_url, options) => {
    if (options.method === 'GET') return response({title:'Current',content:'Original',version:7});
    bodies.push(JSON.parse(options.body));
    return response({message:'This post changed. Reload before saving.'},409);
  }, {id:'synthetic-post'});
  await input(editor.container.querySelector('textarea'), 'My unsaved changes');
  await submit(editor.container);
  assert.equal(bodies[0].version, 7);
  assert.equal(editor.navigations.length, 0);
  assert.equal(editor.container.querySelector('textarea').value, 'My unsaved changes');
  assert.match(editor.container.textContent, /Reload before saving/);
});
