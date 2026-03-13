const crypto = require("crypto");

function verifyPuzzle(seed, nonce) {
  const difficulty = 4; // number of leading zeros required

  const hash = crypto
    .createHash("sha256")
    .update(seed + nonce)
    .digest("hex");

  return hash.startsWith("0".repeat(difficulty));
}

export { verifyPuzzle };