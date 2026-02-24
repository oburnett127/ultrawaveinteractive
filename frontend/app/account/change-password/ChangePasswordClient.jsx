"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import Protected from "@/components/Protected.jsx";
import "./changePassword.css";

export default function ChangePasswordClient() {
  const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  //console.log("RECAPTCHA SITE KEY:", siteKey);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [status, setStatus] = useState({ error: "", success: "" });
  const [isLoading, setIsLoading] = useState(false);

  const abortControllerRef = useRef(null);
  const recaptchaLoadedRef = useRef(false);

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
    if (!siteKey) {
      setStatus({ error: "Missing reCAPTCHA site key.", success: "" });
      return null;
    }

    try {
      await waitForRecaptcha();

      return await window.grecaptcha.execute(siteKey, {
        action: "change_password",
      });
    } catch (err) {
      console.error("reCAPTCHA error:", err);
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

    const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

    if (!backendUrl) {
      throw new Error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
    }

    try {
      const res = await fetch(`${backendUrl}/change-password`, {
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
        console.error("Change password error:", err);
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
      <main id="main-content" className="change-password-container">
        <h2>Change Password</h2>

        <form onSubmit={handleSubmit} noValidate>
          <div className="form-group">
            <label htmlFor="currentPassword">Current Password</label>
            <input
              id="currentPassword"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              disabled={isLoading}
              className="passwordInput"
              autoComplete="current-password"
            />
          </div>

          <div className="form-group">
            <label htmlFor="newPassword">New Password</label>
            <input
              id="newPassword"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              disabled={isLoading}
              className="passwordInput"
              autoComplete="new-password"
            />
          </div>

          <button type="submit" disabled={isLoading}>
            {isLoading ? "Updating..." : "Update Password"}
          </button>
        </form>

        {status.error && <p className="error-msg">⚠️ {status.error}</p>}
        {status.success && <p className="success-msg">✅ {status.success}</p>}
      </main>
    </Protected>
  );
}