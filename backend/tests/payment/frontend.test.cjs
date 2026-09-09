const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const swc = require('../../../frontend/node_modules/next/dist/build/swc');

// Execute the actual component, with hooks and provider/browser APIs replaced.
// No copy of the submission/recovery logic lives in this test.
async function harness({ saved } = {}) {
  await swc.loadBindings();
  const source = fs.readFileSync(require.resolve('../../../frontend/components/SquarePaymentForm.jsx'), 'utf8');
  const compiled = swc.transformSync(source, { filename: 'SquarePaymentForm.jsx',
    jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' } }).code;
  let index = 0;
  const slots = [];
  const effects = [];
  const requests = [];
  const storage = new Map(saved ? [['payment-intent:1', JSON.stringify(saved)]] : []);
  const router = { replace() {} };
  let state = 'UNKNOWN';
  const attempt = () => ({ id: 'attempt-stable', amountCents: 500, currency: 'USD', state });
  const hooks = {
    useRef(initial) { const i = index++; return slots[i] ||= { current: initial }; },
    useState(initial) { const i = index++; if (!(i in slots)) slots[i] = initial; return [slots[i], (value) => { slots[i] = value; }]; },
    useEffect(fn, deps) { const i = index++; if (!slots[i] || deps.some((d, j) => d !== slots[i][j])) { slots[i] = deps; effects.push(fn); } },
  };
  const jsx = (type, props) => ({ type, props });
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports,
    require(name) {
      if (name === 'react') return hooks;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (name === 'next/navigation') return { useRouter: () => router };
      return { default: () => null };
    },
    process: { env: { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: 'test', NEXT_PUBLIC_SQUARE_APPLICATION_ID: 'test', NEXT_PUBLIC_SQUARE_LOCATION_ID: 'test' } },
    crypto: { randomUUID: () => 'client-intent-stable' }, AbortSignal: { timeout: () => undefined },
    localStorage: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    setTimeout, clearTimeout, setInterval: () => 1, clearInterval() {},
    document: { getElementById: () => ({ children: [] }) },
    window: { Square: { payments: () => ({ card: async () => ({ attach: async () => {}, tokenize: async () => ({ status: 'OK', token: 'cnon:synthetic' }) }) }) },
      grecaptcha: { ready: (fn) => fn(), execute: async () => 'synthetic' } },
    fetch: async (url, options = {}) => {
      requests.push([url, options.body ? JSON.parse(options.body) : null]);
      if (url === '/api/auth/me') return { ok: true, json: async () => ({ user: { id: 1 } }) };
      if (url.endsWith('/submit')) throw new Error('network response lost after submission');
      if (url === '/api/payment/latest') return { ok: true, json: async () => ({ attempt: null }) };
      return { ok: true, json: async () => ({ attempt: url === '/api/payment/attempts' ? { ...attempt(), state: 'READY' } : attempt() }) };
    },
  });
  let tree;
  function render() { index = 0; tree = module.exports.default(); }
  async function flush() {
    for (let i = 0; i < 5; i++) { render(); for (const effect of effects.splice(0)) effect(); await new Promise((r) => setImmediate(r)); }
    render();
  }
  function find(predicate, node = tree) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (const child of node) { const hit = find(predicate, child); if (hit) return hit; } return null; }
    if (predicate(node)) return node;
    return find(predicate, node.props?.children ?? null);
  }
  await flush();
  return { requests, storage, flush, find, setState(value) { state = value; } };
}
test('uncertain submit disables fresh charge and checks/reuses the same server attempt', async () => {
  const h = await harness();
  h.find((n) => n.type === 'input').props.onChange({ target: { value: '5.00' } }); await h.flush();
  await h.find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} }); await h.flush();
  assert.equal(h.find((n) => n.type === 'button' && n.props.type === 'submit').props.disabled, true);
  assert.equal(h.find((n) => n.props?.children === 'Start a new payment'), null);
  await h.find((n) => n.props?.children === 'Check payment status').props.onClick(); await h.flush();
  assert.ok(h.requests.some(([url]) => url === '/api/payment/attempts/attempt-stable'));
  assert.equal(h.requests.filter(([url]) => url.endsWith('/submit')).length, 1);
  assert.equal(h.requests.filter(([url]) => url === '/api/payment/attempts').length, 1);
  h.setState('COMPLETED');
  await h.find((n) => n.props?.children === 'Check payment status').props.onClick(); await h.flush();
  assert.ok(h.find((n) => n.props?.children === 'Start a new payment'));
});
test('reload recovers persisted attempt without creating or submitting a fresh charge', async () => {
  const h = await harness({ saved: { id: 'attempt-stable', clientRequestId: 'stable-intent', amount: '5.00' } });
  assert.ok(h.requests.some(([url]) => url === '/api/payment/attempts/attempt-stable'));
  assert.equal(h.requests.filter(([url]) => url === '/api/payment/attempts' || url.endsWith('/submit')).length, 0);
  assert.equal(h.find((n) => n.type === 'button' && n.props.type === 'submit').props.disabled, true);
});
