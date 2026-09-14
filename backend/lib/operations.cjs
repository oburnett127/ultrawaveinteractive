const { deadline } = require('./deadline.cjs');
const state = { started: false, draining: false };
const activeOperations = new Set();
function trackOperation(work) {
  if (state.draining) return Promise.reject(new Error('Instance draining'));
  const operation = Promise.resolve().then(work);
  activeOperations.add(operation);
  operation.then(() => activeOperations.delete(operation), () => activeOperations.delete(operation));
  return operation;
}
async function waitForOperations() { await Promise.allSettled([...activeOperations]); }
function makeReadiness({ state, mysql, redis, timeoutMs = 1500 }) {
  return async () => {
    if (!state.started || state.draining) return { status: state.draining ? 'draining' : 'starting' };
    const check = async work => { try { await deadline(work, timeoutMs); return 'ok'; } catch { return 'unavailable'; } };
    const [database, store] = await Promise.all([check(mysql), check(async () => {
      const client = await redis(); if (await client.ping() !== 'PONG') throw new Error('Unavailable');
    })]);
    return { status: state.draining ? 'draining' : database === 'ok' && store === 'ok' ? 'ready' : 'unavailable', database, redis: store };
  };
}
function makeShutdown({ state, server, stopWorker, disconnect, closeRedis, finish, waitOperations = async () => {}, graceMs = 45000, httpMs = 5000 }) {
  let running, failed = false;
  return function shutdown(fatal = false) {
    failed ||= fatal === true;
    if (running) return running;
    state.draining = true;
    require("./logger.cjs").info("Shutdown draining", { category: "draining" });
    global.__SHUTTING_DOWN__ = true;
    running = (async () => {
      // Stop contract prevents new jobs immediately, while retaining the in-flight promise.
      const worker = Promise.resolve().then(stopWorker);
      worker.catch(() => {});
      const cleanup = async () => {
        // Reap keep-alive sockets as in-flight responses become idle; otherwise
        // a completed response can consume the entire drain grace period.
        const idleSweep = setInterval(() => server.closeIdleConnections?.(), 25);
        try {
          await deadline(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())), httpMs,
            () => server.closeAllConnections()).catch(() => { failed = true; });
        } finally { clearInterval(idleSweep); }
        // Never disconnect stores underneath an externally uncertain active payment.
        await worker;
        await waitOperations();
        for (const task of [disconnect, closeRedis]) {
          try { await deadline(task, 2000); } catch { failed = true; }
        }
      };
      try { await deadline(cleanup, graceMs); } catch { failed = true; }
      finish(failed ? 1 : 0);
    })();
    return running;
  };
}
module.exports = { state, makeReadiness, makeShutdown, trackOperation, waitForOperations };
