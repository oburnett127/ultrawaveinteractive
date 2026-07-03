"use client";

import { useState } from "react";
import Script from "next/script";
import styles from "./ForgotPassword.module.css";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL;
const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

export default function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function getRecaptchaToken() {
    if (!SITE_KEY) {
      throw new Error("Missing reCAPTCHA site key.");
    }

    if (!window.grecaptcha) {
      throw new Error("reCAPTCHA has not loaded yet.");
    }

    return await window.grecaptcha.execute(SITE_KEY, {
      action: "forgot_password",
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();

    setStatusMessage("");
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      const recaptchaToken = await getRecaptchaToken();

      const url = `${BACKEND_URL}/api/auth/forgot-password`;

      //console.log("Fetching:", url);

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          email,
          recaptchaToken,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(
          data.error || "Unable to submit password reset request."
        );
      }

      setStatusMessage(data.message);
      setEmail("");
    } catch (err) {
      setErrorMessage(err.message || "Something went wrong.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      {SITE_KEY && (
        <Script
          src={`https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`}
          strategy="afterInteractive"
        />
      )}

      <main className={styles.container}>
        <h1>Forgot Password</h1>

        <p className={styles.instructions}>
          Enter your email address. If an account exists, password reset
          instructions will be sent.
        </p>

        <form onSubmit={handleSubmit} className={styles.form} noValidate>
          <div className={styles.formGroup}>
            <label htmlFor="email">Email address</label>

            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          {statusMessage && (
            <p className={styles.successMessage}>{statusMessage}</p>
          )}

          {errorMessage && (
            <p className={styles.errorMessage}>{errorMessage}</p>
          )}

          <button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Sending..." : "Send Reset Link"}
          </button>
        </form>
      </main>
    </>
  );
}