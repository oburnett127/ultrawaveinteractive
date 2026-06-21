"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export default function VerifyOTPForm() {
  const router = useRouter();

  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [nonce, setNonce] = useState(null);

  const hasRun = useRef(false);

  const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  async function getRecaptchaToken() {
    if (!siteKey) {
      throw new Error("reCAPTCHA site key is missing.");
    }

    if (!window.grecaptcha) {
      throw new Error("reCAPTCHA is not ready yet.");
    }

    await new Promise((resolve) => {
      window.grecaptcha.ready(resolve);
    });

    return window.grecaptcha.execute(siteKey, {
      action: "otp",
    });
  }

  async function initOtp() {
    const res = await fetch("/api/otp/init", {
      method: "POST",
      credentials: "include",
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data?.nonce) {
      throw new Error(data.error || "Failed to initialize OTP.");
    }

    setNonce(data.nonce);
    return data.nonce;
  }

  async function sendOtpWithNonce(nonceValue) {
    if (sending || cooldown > 0) return;

    try {
      setSending(true);
      setInfo("Sending code...");
      setError("");

      const recaptchaToken = await getRecaptchaToken();

      const res = await fetch("/api/otp/send", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recaptchaToken,
          nonce: nonceValue,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "Failed to send OTP.");
      }

      setInfo("We sent a 6-digit code to your email.");
      setCooldown(30);
    } catch (err) {
      setError(err.message || "Failed to send OTP.");
      setInfo("");
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    async function initAndSend() {
      if (hasRun.current) return;
      hasRun.current = true;

      try {
        const freshNonce = await initOtp();
        await sendOtpWithNonce(freshNonce);
      } catch (err) {
        setError(err.message || "Failed to initialize OTP.");
      }
    }

    initAndSend();
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;

    const timer = setTimeout(() => {
      setCooldown((n) => Math.max(n - 1, 0));
    }, 1000);

    return () => clearTimeout(timer);
  }, [cooldown]);

  async function handleVerify(e) {
    e.preventDefault();

    if (busy) return;

    const cleanedOtp = otp.trim();

    if (!/^\d{6}$/.test(cleanedOtp)) {
      setError("Enter the 6-digit code.");
      return;
    }

    try {
      setBusy(true);
      setError("");
      setInfo("");

      const recaptchaToken = await getRecaptchaToken();

      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: cleanedOtp,
          recaptchaToken,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "OTP verification failed.");
      }

      window.dispatchEvent(new Event("auth-changed"));
      router.push("/dashboard");
    } catch (err) {
      setError(err.message || "OTP verification failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    if (sending || cooldown > 0) return;

    try {
      setError("");
      setInfo("");

      const freshNonce = await initOtp();
      await sendOtpWithNonce(freshNonce);
    } catch (err) {
      setError(err.message || "Failed to resend OTP.");
    }
  }

  return (
    <div className="verify-form">
      <h1>Verify OTP</h1>

      {info && (
        <div className="info-box" role="status" aria-live="polite">
          {info}
        </div>
      )}

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleVerify} className="verify-form-inner" noValidate>
        <label htmlFor="otp">6-digit code</label>

        <input
          id="otp"
          name="otp"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={otp}
          onChange={(e) => {
            const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 6);
            setOtp(digitsOnly);
          }}
          className="verify-input"
          placeholder="123456"
          disabled={busy}
        />

        <button type="submit" disabled={busy || sending}>
          {busy ? "Verifying..." : "Verify"}
        </button>
      </form>

      <button
        type="button"
        onClick={handleResend}
        disabled={sending || busy || cooldown > 0}
      >
        {sending
          ? "Sending..."
          : cooldown > 0
          ? `Resend in ${cooldown}s`
          : "Resend code"}
      </button>
    </div>
  );
}