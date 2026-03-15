const crypto = require("crypto");

function verifyPuzzle(seed, nonce) {
  const hash = crypto
    .createHash("sha256")
    .update(seed + nonce)
    .digest();

  return hash[0] === 0 && hash[1] < 16;
}

module.exports = verifyPuzzle;