"use client";

import { useState } from "react";
import { executeRecaptcha } from "@/lib/recaptcha.cjs";
import styles from "@/components/RegisterForm.module.css";

export default function RegisterForm() {
  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  const [accepted, setAccepted] = useState(false);
  const [verified, setVerified] = useState(false);
  const [code, setCode] = useState("");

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
    try { return await executeRecaptcha(SITE_KEY, "register"); }
    catch (err) { setErrorMsg(err.message); return null; }
  }

  // ------------------------------------
  // Handle Registration
  // ------------------------------------
  async function handleRegister(e) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");

    // 🔒 Read env var ONLY here
    const API_BASE = "/api";

    if (!API_BASE) {
      //logger.error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
      setErrorMsg("Site configuration error. Please try again later.");
      return;
    }

    if (!emailText.trim() || !password || !name.trim()) {
      setErrorMsg("All fields are required.");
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
    const timeout = setTimeout(() => controller.abort(), 15000);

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
        setErrorMsg("Too many registration attempts. Please try again later.");
        return; // ⛔ STOP — do NOT redirect
      }

      if (!res.ok || data.ok !== true) {
        throw new Error(data?.error || `Server returned ${res.status}`);
      }

      setAccepted(true);
      setPassword("");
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

  async function handleVerify(e) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");
    if (!/^\d{6}$/.test(code)) { setErrorMsg("Enter the 6-digit registration code."); return; }
    setSubmitting(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const recaptchaToken = await executeRecaptcha(SITE_KEY, "register");
      const res = await fetch("/api/register/verify", {
        method: "POST", credentials: "include", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailText, code, recaptchaToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok !== true) throw new Error(res.status === 429
        ? "Too many verification attempts. Please try again later."
        : data.error || "Verification could not be confirmed. Please try again.");
      setVerified(true); setCode("");
    } catch (err) {
      setErrorMsg(err.name === "AbortError" ? "Request timed out. Please try again." : err.message);
    } finally { clearTimeout(timeout); setSubmitting(false); }
  }

  return (
    <>


      <div className={styles.registerStyling}>

        <h1>Create Account</h1>
        <p>Use at least 8 characters, including a letter, number, and symbol, and no more than 72 UTF-8 bytes.</p>

        {!SITE_KEY && (
          <p className="red-text">
            Missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY — reCAPTCHA will not load.
          </p>
        )}

        {verified ? (
          <p role="status">Email verified. Continue to <a href="/signin">sign in</a> or use <a href="/forgot-password">password recovery</a> if needed.</p>
        ) : accepted ? (
          <>
            <p role="status">Request accepted. If email delivery succeeds, enter the registration code sent to this address. No account is created until verification.</p>
            <form onSubmit={handleVerify} noValidate>
              <label>Registration code
                <input value={code} onChange={e => setCode(e.target.value)} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} disabled={submitting} />
              </label>
              {errorMsg && <p className="red-text">{errorMsg}</p>}
              <button type="submit" disabled={submitting}>{submitting ? "Verifying..." : "Verify email"}</button>
              <button type="button" disabled={submitting} onClick={() => { setAccepted(false); setCode(""); setErrorMsg(""); }}>Start a new registration request</button>
            </form>
          </>
        ) : <form onSubmit={handleRegister} noValidate>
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
                autoComplete="newPassword"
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
            {submitting ? "Submitting..." : "Create Account"}
          </button>
        </form>}
      </div>
    </>
  );
}