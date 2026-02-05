"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter } from "next/navigation";

export default function VerifyOTPForm() {

  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const router = useRouter();

  const didSendRef = useRef(false);
  const recaptchaReadyRef = useRef(false);

  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  // -----------------------------------------------------
  // reCAPTCHA token helper
  // -----------------------------------------------------
  async function getRecaptchaToken() {
    if (!window.grecaptcha || !recaptchaReadyRef.current) return null;

    try {
      return await window.grecaptcha.execute(SITE_KEY, { action: "otp" });
    } catch {
      return null;
    }
  }

  async function waitForRecaptcha(maxWaitMs = 2000) {
    const start = Date.now();
    while (!recaptchaReadyRef.current && Date.now() - start < maxWaitMs) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  // -----------------------------------------------------
  // Auto-send OTP on mount
  // -----------------------------------------------------
  useEffect(() => {

    const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

    if (!backendUrl) {
      throw new Error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
    }

    const email = (localStorage.getItem("otpEmail") || "").trim().toLowerCase();

    if (!email) {
      setError("Missing email. Please sign in again.");
      router.replace("/signin");
      return;
    }

    if (didSendRef.current) return;
    didSendRef.current = true;

    (async () => {
      try {
        setSending(true);
        setInfo("Sending code...");
        setError("");

        await waitForRecaptcha();
        const recaptchaToken = await getRecaptchaToken();
        if (!recaptchaToken) {
          setError("Unable to load security verification.");
          return;
        }

        const res = await fetch(`${backendUrl}/otp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ email, recaptchaToken }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        setInfo("We sent a 6-digit code to your email.");
        setCooldown(30);
      } catch (err) {
        setError(err.message || "Failed to send OTP.");
      } finally {
        setSending(false);
      }
    })();
  }, []);

  // -----------------------------------------------------
  // Cooldown timer
  // -----------------------------------------------------
  useEffect(() => {
    if (!cooldown) return;

    const timer = setInterval(() => {
      setCooldown((n) => (n > 0 ? n - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [cooldown]);

  // -----------------------------------------------------
  // Verify OTP
  // -----------------------------------------------------
  async function handleVerify(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setInfo("");

    const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

    if (!backendUrl) {
      throw new Error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
    }

    try {
      const email = (localStorage.getItem("otpEmail") || "").trim().toLowerCase();
      if (!email) throw new Error("Missing email.");

      const recaptchaToken = await getRecaptchaToken();
      if (!recaptchaToken) throw new Error("Security verification failed.");

      const res = await fetch(`${backendUrl}/otp/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, otp, recaptchaToken }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      // ✅ DB flag updated — backend now allows access
      router.replace("/squarepaymentpage");
    } catch (err) {
      setError(err.message || "OTP verification failed.");
    } finally {
      setBusy(false);
    }
  }

  // -----------------------------------------------------
  // Resend OTP
  // -----------------------------------------------------
  async function handleResend() {
    const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

    if (!backendUrl) {
      throw new Error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
    }
    
    const email = (localStorage.getItem("otpEmail") || "").trim().toLowerCase();
    if (!email) {
      router.replace("/signin");
      return;
    }

    try {
      setSending(true);
      setInfo("Resending code...");
      setError("");

      await waitForRecaptcha();
      const recaptchaToken = await getRecaptchaToken();
      if (!recaptchaToken) throw new Error("Security verification failed.");

      const res = await fetch(`${backendUrl}/otp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, recaptchaToken }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setInfo("A new code was sent.");
      setCooldown(30);
    } catch (err) {
      setError(err.message || "Failed to resend OTP.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Script
        src={`https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`}
        strategy="afterInteractive"
        onLoad={() => {
          if (window.grecaptcha) {
            window.grecaptcha.ready(() => {
              recaptchaReadyRef.current = true;
            });
          }
        }}
        onError={() => {
          setError("Failed to load reCAPTCHA.");
        }}
      />

      <div className="verify-form">
        <h1>Verify OTP</h1>

        {info && <div className="info-box">{info}</div>}
        {error && (
          <div role="alert" className="error-box">
            {error}
          </div>
        )}

        <form onSubmit={handleVerify} className="verify-form-inner">
          <label>
            6-digit code
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              className="verify-input"
              placeholder="123456"
            />
          </label>

          <button type="submit" disabled={busy} className="verify-button">
            {busy ? "Verifying..." : "Verify"}
          </button>
        </form>

        <div className="resend-container">
          <button
            type="button"
            onClick={handleResend}
            disabled={sending || cooldown > 0}
            className="resend-button"
          >
            {sending
              ? "Sending..."
              : cooldown > 0
              ? `Resend in ${cooldown}s`
              : "Resend code"}
          </button>
        </div>
      </div>
    </>
  );
}