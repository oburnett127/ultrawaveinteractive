// backend/services/login.service.cjs
const { compare } = require("bcryptjs");
const prisma = require("../lib/prisma.cjs");

const MAX_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

/* --------------------------------------------------
   reCAPTCHA v3 verification
-------------------------------------------------- */
async function verifyRecaptcha(token) {
  const secret = process.env.RECAPTCHA_SECRET_KEY;
  if (!secret || !token) return false;

  try {
    const params = new URLSearchParams({
      secret,
      response: token,
    });

    const res = await fetch(
      "https://www.google.com/recaptcha/api/siteverify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      }
    );

    if (!res.ok) return false;

    const data = await res.json();
    return !!data.success;
  } catch {
    return false;
  }
}

/* --------------------------------------------------
   helpers
-------------------------------------------------- */
async function incrementFailedLogin(user) {
  const attempts = user.failedLoginAttempts + 1;

  if (attempts >= MAX_ATTEMPTS) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: attempts,
        lockoutUntil: new Date(
          Date.now() + LOCKOUT_MINUTES * 60_000
        ),
      },
    });

    const err = new Error("Account locked for 15 minutes.");
    err.code = "LOCKED";
    throw err;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: attempts,
    },
  });

  const err = new Error("Invalid email or password.");
  err.code = "INVALID";
  throw err;
}

async function resetFailedLogin(userId) {
  await prisma.user.update({
    where: { id: userId },
    data: {
      failedLoginAttempts: 0,
      lockoutUntil: null,
    },
  });
}

/* --------------------------------------------------
   MAIN LOGIN FUNCTION
-------------------------------------------------- */
async function loginUser({ emailAddress, password, recaptchaToken }) {
  const email = String(emailAddress || "").trim().toLowerCase();

  // ----------------------------------------
  // Validation
  // ----------------------------------------
  if (!email || !password || !recaptchaToken) {
    console.log("[loginUser] Missing fields:", {
      email,
      hasPassword: !!password,
      hasRecaptcha: !!recaptchaToken,
    });

    const err = new Error("Missing credentials.");
    err.code = "INVALID";
    throw err;
  }

  // Optional: stronger email validation
  const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (!isValidEmail) {
    const err = new Error("Invalid email format.");
    err.code = "INVALID_EMAIL";
    throw err;
  }

  // ----------------------------------------
  // Backend request
  // ----------------------------------------
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        email,
        password,
        recaptchaToken,
      }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const err = new Error(data?.error || "Login failed.");
      err.code = "LOGIN_FAILED";
      throw err;
    }

    return data;
  } catch (err) {
    console.error("[loginUser] Error:", err);
    throw err;
  }
}

module.exports = { loginUser };
