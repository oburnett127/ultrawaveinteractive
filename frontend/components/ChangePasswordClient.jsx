"use client";

import { useEffect, useRef, useState } from "react";
import Protected from "@/components/Protected.jsx";
import Script from "next/script";
import styles from "./ChangePassword.module.css";

export default function ChangePasswordClient() {
  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [status, setStatus] = useState({ error: "", success: "" });
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const abortControllerRef = useRef(null);

  // Abort request on unmount
  useEffect(() => {
    return () => abortControllerRef.current?.abort();
  }, []);

  // -----------------------------------------------------
  // ✅ Robust reCAPTCHA token helper (FIXED)
  // -----------------------------------------------------
  const waitForRecaptcha = async (timeout = 10000) => {
    const start = Date.now();

    while (!window.grecaptcha) {
      if (Date.now() - start > timeout) {
        throw new Error("reCAPTCHA failed to load.");
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    await new Promise((resolve) => window.grecaptcha.ready(resolve));
  };

  const getRecaptchaToken = async () => {
    if (!SITE_KEY) {
      setStatus({ error: "Missing reCAPTCHA site key.", success: "" });
      return null;
    }

    try {
      await waitForRecaptcha();

      return await window.grecaptcha.execute(SITE_KEY, {
        action: "change_password",
      });
    } catch (err) {
      //logger.error("reCAPTCHA error:", err);
      setStatus({
        error: "reCAPTCHA failed. Please refresh and try again.",
        success: "",
      });
      return null;
    }
  };

  // -----------------------------------------------------
  // Frontend password validation
  // -----------------------------------------------------
  const validatePasswords = () => {
    if (!currentPassword.trim() || !newPassword.trim()) {
      return "Both fields are required.";
    }
    if (newPassword.length < 8) {
      return "New password must be at least 8 characters.";
    }
    if (newPassword === currentPassword) {
      return "New password cannot be the same as your current password.";
    }
    if(newPassword !== confirmNewPassword) {
      return "New password and confirm new password must match exactly."
    }
    if (
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      return "New password must include uppercase, lowercase, and a number.";
    }
    return null;
  };

  // -----------------------------------------------------
  // Submit handler
  // -----------------------------------------------------
  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus({ error: "", success: "" });

    const validationError = validatePasswords();
    if (validationError) {
      setStatus({ error: validationError, success: "" });
      return;
    }

    const recaptchaToken = await getRecaptchaToken();
    if (!recaptchaToken) return;

    setIsLoading(true);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // const backendUrl = "/api";

    // if (!backendUrl) {
    //   throw new Error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
    // }

    try {
      const res = await fetch('/api/change-password', {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({
          currentPassword,
          newPassword,
          recaptchaToken,
        }),
      });

      if (res.status === 429) {
        setStatus({
          error: "Too many requests. Please wait and try again.",
          success: "",
        });
        return;
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setStatus({
          error: data?.error || `Request failed (${res.status})`,
          success: "",
        });
      } else {
        setStatus({
          error: "",
          success: data?.message || "Password changed successfully!",
        });
        setCurrentPassword("");
        setNewPassword("");
      }
    } catch (err) {
      if (err?.name !== "AbortError") {
        //logger.error("Change password error:", err.message, err.stack);
        setStatus({
          error: "Unable to connect. Please try again later.",
          success: "",
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Protected otpRequired>
       <Script
        src={`https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`}
        strategy="afterInteractive"
      />
      <main id="main-content" className={styles.changePasswordContainer}>
        <h2>Change Password</h2>

        {!SITE_KEY && (
          <p className="red-text">
            Missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY — reCAPTCHA will not load.
          </p>
        )}

        <form onSubmit={handleSubmit} noValidate>
  <div className={styles.formGroup}>
    <label htmlFor="currentPassword" className={styles.formLabel}>
      Current Password
    </label>

    <div className={styles.passwordRow}>
      <input
        id="currentPassword"
        type={showPassword ? "text" : "password"}
        value={currentPassword}
        onChange={(e) => setCurrentPassword(e.target.value)}
        required
        disabled={isLoading}
        className={styles.passwordInput}
        autoComplete="current-password"
      />

      <button
        type="button"
        className={styles.showPasswordButton}
        onClick={() => setShowPassword((prev) => !prev)}
        aria-label={showPassword ? "Hide current password" : "Show current password"}
      >
        {showPassword ? "Hide" : "Show"}
      </button>
    </div>
  </div>

  <div className={styles.formGroup}>
    <label htmlFor="newPassword" className={styles.formLabel}>
      New Password
    </label>

    <div className={styles.passwordRow}>
      <input
        id="newPassword"
        type={showPassword ? "text" : "password"}
        value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)}
        required
        disabled={isLoading}
        className={styles.passwordInput}
        autoComplete="new-password"
      />

      <button
        type="button"
        className={styles.showPasswordButton}
        onClick={() => setShowPassword((prev) => !prev)}
        aria-label={showPassword ? "Hide new password" : "Show new password"}
      >
        {showPassword ? "Hide" : "Show"}
      </button>
    </div>
  </div>

  <div className={styles.formGroup}>
    <label htmlFor="confirmNewPassword" className={styles.formLabel}>
      Confirm New Password
    </label>

    <div className={styles.passwordRow}>
      <input
        id="confirmNewPassword"
        type={showPassword ? "text" : "password"}
        value={confirmNewPassword}
        onChange={(e) => setConfirmNewPassword(e.target.value)}
        required
        disabled={isLoading}
        className={styles.passwordInput}
        autoComplete="new-password"
      />

      <button
        type="button"
        className={styles.showPasswordButton}
        onClick={() => setShowPassword((prev) => !prev)}
        aria-label={showPassword ? "Hide confirmed new password" : "Show confirmed new password"}
      >
        {showPassword ? "Hide" : "Show"}
      </button>
    </div>
  </div>

  <button type="submit" disabled={isLoading} className={styles.submitButton}>
    {isLoading ? "Updating..." : "Update Password"}
  </button>
</form>

        {status.error && <p className="error-msg">⚠️ {status.error}</p>}
        {status.success && <p className="success-msg">✅ {status.success}</p>}
      </main>
    </Protected>
  );
}