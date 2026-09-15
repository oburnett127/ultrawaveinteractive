self.onmessage = async function (e) {
  const { seed, version, difficulty } = e.data;
  if (version !== 1 || difficulty !== 12 || typeof seed !== 'string' || !/^[a-f0-9]{64}$/.test(seed)) {
    throw new Error('Invalid puzzle protocol');
  }
  const encoder = new TextEncoder();

  const seedBytes = encoder.encode(seed);

  let nonce = 0;

  while (nonce <= 4294967295) {
    const nonceStr = nonce.toString();
    const nonceBytes = encoder.encode(nonceStr);

    const combined = new Uint8Array(seedBytes.length + nonceBytes.length);
    combined.set(seedBytes);
    combined.set(nonceBytes, seedBytes.length);

    const hashBuffer = await crypto.subtle.digest("SHA-256", combined);
    const hashArray = new Uint8Array(hashBuffer);

    // Version 1: the server-selected, unchanged 12-bit work factor.
    if (hashArray[0] === 0 && hashArray[1] < 16) {
      self.postMessage(nonceStr);
      return;
    }

    nonce++;
  }
  throw new Error("Puzzle search exhausted");
};