"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Script from "next/script";
import styles from "@/components/RegisterForm.module.css";

export default function RegisterForm() {
  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  const router = useRouter();

  const [emailText, setEmailText] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // ------------------------------------
  // reCAPTCHA v3 token
  // ------------------------------------
  async function getRecaptchaToken() {
    if (!window.grecaptcha) {
      setErrorMsg("reCAPTCHA failed to load. Please refresh the page.");
      return null;
    }

    try {
      return await window.grecaptcha.execute(SITE_KEY, {
        action: "register",
      });
    } catch (e) {
      //logger.error("reCAPTCHA execute error:", e);
      return null;
    }
  }

  // ------------------------------------
  // Handle Registration
  // ------------------------------------
  async function handleRegister(e) {
    e.preventDefault();
    setErrorMsg("");

    // 🔒 Read env var ONLY here
    const API_BASE = "/api";

    if (!API_BASE) {
      //logger.error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
      setErrorMsg("Site configuration error. Please try again later.");
      return;
    }

    if (!emailText.trim() || !password.trim() || !name.trim()) {
      setErrorMsg("All fields are required.");
      return;
    }

    if (password.length < 8) {
      setErrorMsg("Password must be at least 8 characters.");
      return;
    }

    if (!SITE_KEY) {
      setErrorMsg("Site configuration missing. Please contact support.");
      return;
    }

    const recaptchaToken = await getRecaptchaToken();
    if (!recaptchaToken) return;

    setSubmitting(true);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch(`${API_BASE}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({
          emailText,
          password,
          name,
          recaptchaToken,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 429) {
        setErrorMsg("Too many registration attempts. Please wait 30 minutes.");
        return; // ⛔ STOP — do NOT redirect
      }

      if (!res.ok) {
        throw new Error(data?.error || `Server returned ${res.status}`);
      }

      router.push("/signin");
    } catch (err) {
      if (err.name === "AbortError") {
        setErrorMsg("Request timed out. Please try again.");
      } else {
        //logger.error("Registration error:", err);
        setErrorMsg(err.message || "Registration failed.");
      }
    } finally {
      clearTimeout(timeout);
      setSubmitting(false);
    }
  }

  return (
    <>
      <Script
          src={`https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`}
          strategy="afterInteractive"
        />
        
      <div className={styles.registerStyling}>

        <h1>Create Account</h1>

        {!SITE_KEY && (
          <p className="red-text">
            Missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY — reCAPTCHA will not load.
          </p>
        )}

        <form onSubmit={handleRegister} noValidate>
          <label>
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              type="text"
              disabled={submitting}
              autoComplete="name"
            />
          </label>

          <label>
            Email
            <input
              value={emailText}
              onChange={(e) => setEmailText(e.target.value)}
              required
              type="email"
              disabled={submitting}
              autoComplete="email"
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
                disabled={submitting}
                minLength={8}
                autoComplete="new-password"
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

          {errorMsg && <p className="red-text">⚠️ {errorMsg}</p>}

          <button type="submit" disabled={submitting}>
            {submitting ? "Creating..." : "Create Account"}
          </button>
        </form>
      </div>
    </>
  );
}