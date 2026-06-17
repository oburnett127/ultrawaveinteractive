"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Script from "next/script";
import styles from './SignInForm.module.css';

const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

export default function SignInForm() {

console.log('sign in form rendered');

  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  
  //const backendUrl = "/api";

  async function handleSubmit(e) {

console.log('1');

    e.preventDefault();

console.log('2');

    if (loading) return;

console.log('3');

    setErr("");

console.log('4');

    if (!email.trim() || !password.trim()) {
      setErr("Email and password are required.");
      return;
    }

console.log('5');

    setLoading(true);

    try {

console.log('6');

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

console.log('7');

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

console.log('pigs');

      const data = await res.json().catch(() => ({}));

console.log('spiders');

      if (!res.ok) {
        throw new Error(data.error || "Login failed");
      }

console.log('rats');

      // ✅ OTP required → go to verify page
      if (data.requiresOtp) {
        router.push("/verifyotp");
        return;
      }

console.log('baboons');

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
      <form onSubmit={handleSubmit} className="signin-form" noValidate>
        <h1>Sign in</h1>

        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          disabled={loading}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="signin-input"
          autoComplete="email"
        />

        <label htmlFor="password">Password</label>
        <div className="inputWrapper">
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            disabled={loading}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="passwordInput"
            autoComplete="current-password"
          />

          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
          
        </div>

        <button type="submit" disabled={loading} onClick={() => console.log("BUTTON CLICKED")}>
          {loading ? "Signing in..." : "Sign in"}
        </button>

        {err && <p className="signin-error">⚠️ {err}</p>}
      </form>
    </>
  );
}