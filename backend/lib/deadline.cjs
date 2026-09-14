// Bounds the caller's wait; cancellation of underlying work is explicit at each boundary.
function deadline(work, ms, onTimeout = () => {}) {
  let timer;
  return Promise.race([
    Promise.resolve().then(work),
    new Promise((_, reject) => { timer = setTimeout(() => {
      try { onTimeout(); } catch { /* timeout still rejects */ }
      const error = new Error('Dependency deadline exceeded'); error.code = 'DEPENDENCY_TIMEOUT'; reject(error);
    }, ms); }),
  ]).finally(() => clearTimeout(timer));
}
module.exports = { deadline };
