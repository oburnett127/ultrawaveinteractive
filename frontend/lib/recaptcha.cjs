// Each authentication page can load reCAPTCHA independently. Loading, ready(),
// and execute() all have bounded failure paths, including blocked scripts.
function makeRecaptchaClient({ getWindow = () => window, getDocument = () => document, timeoutMs = 10000 } = {}) {
  let loading;
  function ensure(siteKey) {
    if (typeof siteKey !== 'string' || !siteKey) return Promise.reject(new Error('Verification is unavailable. Please try again later.'));
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const win = getWindow(), doc = getDocument();
      let script, done = false;
      const finish = (error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        script?.removeEventListener('load', ready);
        script?.removeEventListener('error', failed);
        if (error) reject(error); else resolve(win.grecaptcha);
      };
      const failed = () => finish(new Error('Verification failed to load. Refresh the page and try again.'));
      const ready = () => {
        try {
          if (!win.grecaptcha?.ready || !win.grecaptcha?.execute) return failed();
          win.grecaptcha.ready(() => finish());
        } catch { failed(); }
      };
      const timer = setTimeout(failed, timeoutMs);
      if (win.grecaptcha) { ready(); return; }
      const src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
      script = Array.from(doc.scripts).find(s => s.src === src);
      const created = !script;
      if (created) { script = doc.createElement('script'); script.src = src; script.async = true; }
      script.addEventListener('load', ready);
      script.addEventListener('error', failed);
      if (created) doc.head.appendChild(script);
    });
    return loading;
  }
  async function execute(siteKey, action) {
    const api = await ensure(siteKey);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Verification timed out. Please try again.')), timeoutMs);
      Promise.resolve().then(() => api.execute(siteKey, { action })).then(resolve, () => reject(new Error('Verification failed. Please try again.'))).finally(() => clearTimeout(timer));
    });
  }
  return { ensure, execute };
}
const client = makeRecaptchaClient();
module.exports = { makeRecaptchaClient, ensureRecaptcha: client.ensure, executeRecaptcha: client.execute };
