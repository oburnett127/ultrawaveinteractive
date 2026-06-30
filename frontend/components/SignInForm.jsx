"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Script from "next/script";
import styles from './SignInForm.module.css';

export default function SignInForm() {
  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  
  //const backendUrl = "/api";

  async function handleSubmit(e) {
    e.preventDefault();

    if (loading) return;

    setErr("");

    if (!email.trim() || !password.trim()) {
      setErr("Email and password are required.");
      return;
    }

    setLoading(true);

    try {
      let recaptchaToken = null;

      if (window.grecaptcha && SITE_KEY) {
        recaptchaToken = await new Promise((resolve, reject) => {
          try {
            window.grecaptcha.ready(() => {
              window.grecaptcha
                .execute(SITE_KEY, { action: "login" })
                .then(resolve)
                .catch(reject);
            });
          } catch (err) {
            reject(err);
          }
        });
      }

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
        throw new Error(data.error || "Login failed");
      }

      // ✅ OTP required → go to verify page
      if (data.requiresOtp) {
        router.push("/verifyotp");
        return;
      }

      // (Optional future case: direct login without OTP)
      router.push("/dashboard");
    } catch (error) {
      setErr(error.message || "Login failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Script
        src={`https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`}
        strategy="afterInteractive"
      />
      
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