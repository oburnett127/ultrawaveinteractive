async function solvePuzzle(seed) {
  let nonce = 0;

  while (true) {
    const text = seed + nonce;

    const hashBuffer = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(text)
    );

    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    if (hashHex.startsWith("0000")) {
      return nonce;
    }

    nonce++;
  }
}

module.exports = {
  solvePuzzle
};