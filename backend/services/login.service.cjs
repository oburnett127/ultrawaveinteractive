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
async function loginUser({ email, password, recaptchaToken }) {
  email = String(email || "").trim().toLowerCase();

  if (!email || !password || !recaptchaToken) {
    const err = new Error("Missing credentials.");
    err.code = "INVALID";
    throw err;
  }

  // 1️⃣ Verify reCAPTCHA
  const recaptchaOk = await verifyRecaptcha(recaptchaToken);
  if (!recaptchaOk) {
    const err = new Error("reCAPTCHA verification failed.");
    err.code = "INVALID";
    throw err;
  }

  // 2️⃣ Fetch user
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      hashedPassword: true,
      otpVerified: true,
      failedLoginAttempts: true,
      lockoutUntil: true,
    },
  });

  if (!user || !user.hashedPassword) {
    const err = new Error("Invalid email or password.");
    err.code = "INVALID";
    throw err;
  }

  // 3️⃣ Check lockout
  if (user.lockoutUntil && user.lockoutUntil > new Date()) {
    const err = new Error("Account locked for 15 minutes.");
    err.code = "LOCKED";
    throw err;
  }

  // 4️⃣ Compare password
  const isValid = await compare(password, user.hashedPassword);
  if (!isValid) {
    await incrementFailedLogin(user);
  }

  // 5️⃣ Success → reset counters
  await resetFailedLogin(user.id);

  // 6️⃣ Return minimal user object (for NextAuth)
  return {
    id: user.id,
    email: user.email,
    otpVerified: user.otpVerified ?? false,
  };
}

module.exports = { loginUser };
