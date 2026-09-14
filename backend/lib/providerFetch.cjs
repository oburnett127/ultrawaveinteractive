// SDK timeouts can stop at response headers. Buffer JSON provider responses under
// one deadline so a stalled body cannot keep a request/worker alive indefinitely.
function providerFetch(timeoutMs, fetchImpl = (...args) => fetch(...args)) {
  return async (url, options = {}) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, timeoutMs);
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) abort();
    try {
      const response = await fetchImpl(url, { ...options, signal: controller.signal });
      const body = await response.arrayBuffer();
      return new Response([204, 205, 304].includes(response.status) ? null : body,
        { status: response.status, statusText: response.statusText, headers: response.headers });
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
    }
  };
}
module.exports = { providerFetch };
