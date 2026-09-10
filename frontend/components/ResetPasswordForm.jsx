"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { executeRecaptcha } from "@/lib/recaptcha.cjs";
import styles from "./ResetPassword.module.css";

const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

export default function ResetPasswordForm({ token }) {
  const router = useRouter();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const getRecaptchaToken = () => executeRecaptcha(SITE_KEY, "reset_password");

  function validatePassword() {
    if (!token) {
      return "Missing password reset token.";
    }

    if (!newPassword) return "Enter a new password.";

    if (newPassword !== confirmPassword) {
      return "Passwords do not match.";
    }

    return "";
  }

  async function handleSubmit(event) {
    event.preventDefault();

    setStatusMessage("");
    setErrorMessage("");

    const validationError = validatePassword();

    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSubmitting(true);

    try {
      const recaptchaToken = await getRecaptchaToken();

      const url = "/api/auth/reset-password";

      const response = await fetch(url, {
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
      window.dispatchEvent(new Event("auth-changed"));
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


      <main className={styles.container}>
        <h1>Reset Password</h1>
        <p>Use at least 8 characters, including a letter, number, and symbol, and no more than 72 UTF-8 bytes.</p>
        <p><a href="/forgot-password">Request a new reset link</a></p>

        {!token && (
          <p className={styles.errorMessage}>
            This password reset link is missing a token.
          </p>
        )}

        <form onSubmit={handleSubmit} className={styles.form} noValidate>
          <div className={styles.formGroup}>
            <label htmlFor="newPassword">New password</label>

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

          <div className={styles.formGroup}>
            <label htmlFor="confirmPassword">Confirm new password</label>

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