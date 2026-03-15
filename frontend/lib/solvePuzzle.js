function solvePuzzle(seed) {
  return new Promise((resolve) => {
    const worker = new Worker("/puzzleWorker.js");

    worker.postMessage({ seed });

    worker.onmessage = (e) => {
      resolve(e.data);
      worker.terminate();
    };
  });
}

module.exports = {
  solvePuzzle
};