
"use strict";

function makeRecaptchaClient({
  getWindow = () => window,
  getDocument = () => document,
  timeoutMs = 10000,
} = {}) {
  let loading = null;
  let loadingSiteKey = null;

  function ensure(siteKey) {
    if (typeof siteKey !== "string" || !siteKey.trim()) {
      return Promise.reject(
        new Error("Verification is unavailable. Please try again later.")
      );
    }

    if (loading) {
      if (loadingSiteKey !== siteKey) {
        return Promise.reject(
          new Error("Verification configuration changed. Refresh the page.")
        );
      }

      return loading;
    }

    loadingSiteKey = siteKey;

    const attempt = new Promise((resolve, reject) => {
      const win = getWindow();
      const doc = getDocument();

      let script = null;
      let timer = null;
      let finished = false;

      const cleanup = () => {
        if (timer !== null) {
          clearTimeout(timer);
        }

        script?.removeEventListener("load", onLoad);
        script?.removeEventListener("error", onError);
      };

      const finish = (error = null) => {
        if (finished) return;

        finished = true;
        cleanup();

        if (error) {
          // A failed script cannot fire another load event on retry.
          script?.remove();
          reject(error);
        } else {
          resolve(win.grecaptcha);
        }
      };

      const fail = () => {
        finish(
          new Error(
            "Verification failed to load. Refresh the page and try again."
          )
        );
      };

      const checkReady = () => {
        try {
          const api = win.grecaptcha;

          if (
            typeof api?.ready !== "function" ||
            typeof api?.execute !== "function"
          ) {
            return false;
          }

          api.ready(() => {
            if (
              typeof win.grecaptcha?.execute === "function"
            ) {
              finish();
            } else {
              fail();
            }
          });

          return true;
        } catch {
          fail();
          return true;
        }
      };

      const onLoad = () => {
        if (!checkReady()) {
          fail();
        }
      };

      const onError = () => {
        fail();
      };

      timer = setTimeout(fail, timeoutMs);

      if (checkReady()) {
        return;
      }

      const src =
        `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;

      script = Array.from(doc.scripts).find(
        (element) => element.src === src
      );

      if (!script) {
        script = doc.createElement("script");
        script.src = src;
        script.async = true;

        script.addEventListener("load", onLoad);
        script.addEventListener("error", onError);

        doc.head.appendChild(script);
      } else {
        script.addEventListener("load", onLoad);
        script.addEventListener("error", onError);

        // An existing script may have completed loading
        // before these listeners were attached.
        if (checkReady()) {
          return;
        }
      }
    });

    const tracked = attempt.catch((error) => {
      if (loading === tracked) {
        loading = null;
        loadingSiteKey = null;
      }

      throw error;
    });

    loading = tracked;
    return tracked;
  }

  async function execute(siteKey, action) {
    const api = await ensure(siteKey);

    return new Promise((resolve, reject) => {
      let finished = false;

      const timer = setTimeout(() => {
        if (finished) return;

        finished = true;
        reject(
          new Error("Verification timed out. Please try again.")
        );
      }, timeoutMs);

      const finish = (error, token) => {
        if (finished) return;

        finished = true;
        clearTimeout(timer);

        if (error) {
          reject(error);
        } else {
          resolve(token);
        }
      };

      try {
        Promise.resolve()
          .then(() => api.execute(siteKey, { action }))
          .then(
            (token) => {
              if (typeof token !== "string" || !token) {
                finish(
                  new Error("Verification failed. Please try again.")
                );
                return;
              }

              finish(null, token);
            },
            () => {
              finish(
                new Error("Verification failed. Please try again.")
              );
            }
          );
      } catch {
        finish(
          new Error("Verification failed. Please try again.")
        );
      }
    });
  }

  return { ensure, execute };
}

const client = makeRecaptchaClient();

module.exports = {
  makeRecaptchaClient,
  ensureRecaptcha: client.ensure,
  executeRecaptcha: client.execute,
};
