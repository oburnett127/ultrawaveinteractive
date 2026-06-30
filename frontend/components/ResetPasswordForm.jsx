"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { useState } from "react";
import Script from "next/script";
import styles from "@/components/ResetPassword.module.css";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL;
const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

export default function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const token = searchParams.get("token") || "";

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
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
      action: "reset_password",
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();

    setStatusMessage("");
    setErrorMessage("");

    if (!token) {
      setErrorMessage("Missing password reset token.");
      return;
    }

    if (newPassword.length < 12) {
      setErrorMessage("Password must be at least 12 characters long.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);

    try {
      const recaptchaToken = await getRecaptchaToken();

      const response = await fetch(`${BACKEND_URL}/auth/reset-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          token,
          newPassword,
          recaptchaToken,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Unable to reset password.");
      }

      setStatusMessage(data.message);
      setNewPassword("");
      setConfirmPassword("");

      setTimeout(() => {
        router.push("/signin");
      }, 1500);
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
        <h1>Reset Password</h1>

        {!token && (
          <p className={styles.errorMessage}>
            This password reset link is missing a token.
          </p>
        )}

        <form onSubmit={handleSubmit} className={styles.form} noValidate>
          <div className={styles.formGroup}>
            <label htmlFor="newPassword">New password</label>
            <div className={styles.passwordRow}>
              <input
                id="newPassword"
                name="newPassword"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
              />
            </div>
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="confirmPassword">Confirm new password</label>
            <div className={styles.passwordRow}>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </div>
          </div>

          <button
            type="button"
            className={styles.showPasswordButton}
            onClick={() => setShowPasswords((current) => !current)}
          >
            {showPasswords ? "Hide passwords" : "Show passwords"}
          </button>

          {statusMessage && (
            <p className={styles.successMessage}>{statusMessage}</p>
          )}

          {errorMessage && (
            <p className={styles.errorMessage}>{errorMessage}</p>
          )}

          <button type="submit" disabled={isSubmitting || !token}>
            {isSubmitting ? "Resetting..." : "Reset Password"}
          </button>
        </form>
      </main>
    </>
  );
}