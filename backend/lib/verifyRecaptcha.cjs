async function verifyRecaptcha(token, expectedAction) {
  const response = await fetch(
    "https://www.google.com/recaptcha/api/siteverify",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        secret: process.env.RECAPTCHA_SECRET_KEY,
        response: token,
      }),
    }
  );

  const data = await response.json();

  if (!data.success) {
    return false;
  }

  if (data.action !== expectedAction) {
    return false;
  }

  if (data.score < 0.5) {
    return false;
  }

  return true;
}

module.exports = verifyRecaptcha;