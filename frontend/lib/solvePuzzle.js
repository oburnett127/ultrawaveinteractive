function solvePuzzle(challenge, { signal, timeoutMs = 10000, WorkerImpl = Worker } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('Chat initialization cancelled.')); return; }
    if (!challenge || challenge.version !== 1 || challenge.difficulty !== 12 ||
        typeof challenge.seed !== 'string' || !/^[a-f0-9]{64}$/.test(challenge.seed) ||
        typeof challenge.challengeId !== 'string' || !/^[a-f0-9]{64}$/.test(challenge.challengeId)) {
      reject(new Error('Chat initialization failed. Please retry.')); return;
    }
    const worker = new WorkerImpl('/puzzleWorker.js');
    let settled = false;
    const done = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      if (error) reject(error); else resolve(value);
    };
    const abort = () => done(new Error('Chat initialization cancelled.'));
    const timer = setTimeout(() => done(new Error('Chat initialization timed out. Please retry.')), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = event => done(null, event.data);
    worker.onerror = worker.onmessageerror = () => done(new Error('Chat initialization failed. Please retry.'));
    try { worker.postMessage({ seed: challenge.seed, version: challenge.version, difficulty: challenge.difficulty }); } catch { done(new Error('Chat initialization failed. Please retry.')); }
  });
}
module.exports = { solvePuzzle };
