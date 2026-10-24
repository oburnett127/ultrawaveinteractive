"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { executeRecaptcha } from "@/lib/recaptcha.cjs";
import styles from './SignInForm.module.css';

export default function SignInForm() {
  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const inFlight = useRef(false);

  async function handleSubmit(e) {
    e.preventDefault();

    if (inFlight.current) return;

    setErr("");

    if (!email.trim() || !password) {
      setErr("Email and password are required.");
      return;
    }

    inFlight.current = true;
    setLoading(true);

    try {
      const recaptchaToken = await executeRecaptcha(SITE_KEY, "login");

      const res = await fetch('/api/auth/login', {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
          recaptchaToken,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(res.status === 401
          ? "Unable to sign in. Check your credentials or try again later."
          : res.status === 429 ? "Too many sign-in attempts. Please try again later."
          : data.error || "Sign-in service unavailable. Please try again.");
      }

      // ✅ OTP required → go to verify page
      if (data.ok === true && data.requiresOtp === true) {
        router.push("/verifyotp");
        return;
      }

      throw new Error("Sign-in could not be confirmed. Please try again.");
    } catch (error) {
      setErr(error.message || "Login failed. Please try again.");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }

  return (
    <>


      <div className={styles.signinStyling}>

        <h1>Sign in</h1>

        {!SITE_KEY && (
          <p className="red-text">
            Missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY — reCAPTCHA will not load.
          </p>
        )}

        <form onSubmit={handleSubmit} className="signinForm" noValidate>
          <label htmlFor="email">
            Email
            <input
              id="email"
              type="email"
              disabled={loading}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="signinInput"
              autoComplete="email"
              required
            />
          </label>

          <div className={styles.passwordContainer}>
            <label className={styles.passwordLabel}>
              Password
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                type={showPassword ? "text" : "password"}
                disabled={loading}
                minLength={8}
                autoComplete="currentPassword"
                className={styles.passwordInput}
              />
            </label>

            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className={styles.showPasswordButton}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>

          <a href="/forgot-password">Forgot password?</a>

          <button type="submit" disabled={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </button>

          {err && <p className="signin-error">⚠️ {err}</p>}
        </form>
      </div>
    </>
  );
}