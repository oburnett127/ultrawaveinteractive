self.onmessage = async function (e) {
  const { seed } = e.data;
  const encoder = new TextEncoder();

  const seedBytes = encoder.encode(seed);

  let nonce = 0;

  while (true) {
    const nonceStr = nonce.toString();
    const nonceBytes = encoder.encode(nonceStr);

    const combined = new Uint8Array(seedBytes.length + nonceBytes.length);
    combined.set(seedBytes);
    combined.set(nonceBytes, seedBytes.length);

    const hashBuffer = await crypto.subtle.digest("SHA-256", combined);
    const hashArray = new Uint8Array(hashBuffer);

    // easier difficulty
    if (hashArray[0] === 0 && hashArray[1] < 16) {
      self.postMessage(nonceStr);
      return;
    }

    nonce++;
  }
};