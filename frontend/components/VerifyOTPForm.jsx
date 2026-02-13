"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter } from "next/navigation";

export default function VerifyOTPForm() {
  const router = useRouter();

  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [recaptchaLoaded, setRecaptchaLoaded] = useState(false);

  const didSendRef = useRef(false);

  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
  const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  // -----------------------------------------------------
  // Safety checks
  // -----------------------------------------------------
  if (!SITE_KEY) {
    console.error("Missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY in client bundle");
  }

  if (!backendUrl) {
    console.error("Missing NEXT_PUBLIC_API_BASE_URL in client bundle");
  }

  // -----------------------------------------------------
  // Get reCAPTCHA token (safe version)
  // -----------------------------------------------------
  async function getRecaptchaToken() {
    if (!recaptchaLoaded || !window.grecaptcha || !SITE_KEY) {
      return null;
    }

    try {
      return await new Promise((resolve) => {
        window.grecaptcha.ready(async () => {
          try {
            const token = await window.grecaptcha.execute(SITE_KEY, {
              action: "otp",
            });
            resolve(token);
          } catch {
            resolve(null);
          }
        });
      });
    } catch {
      return null;
    }
  }

  // -----------------------------------------------------
  // Auto-send OTP on mount
  // -----------------------------------------------------
  useEffect(() => {
    const email = (localStorage.getItem("otpEmail") || "")
      .trim()
      .toLowerCase();

    if (!email) {
      setError("Missing email. Please sign in again.");
      router.replace("/signin");
      return;
    }

    if (didSendRef.current) return;
    didSendRef.current = true;

    async function sendInitialOTP() {
      try {
        setSending(true);
        setInfo("Sending code...");
        setError("");

        const recaptchaToken = await getRecaptchaToken();
        if (!recaptchaToken) {
          setError("Security verification failed to initialize.");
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
    }

    // Only send once reCAPTCHA is loaded
    if (recaptchaLoaded) {
      sendInitialOTP();
    }
  }, [recaptchaLoaded, router, backendUrl]);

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

    try {
      const email = (localStorage.getItem("otpEmail") || "")
        .trim()
        .toLowerCase();

      if (!email) throw new Error("Missing email.");

      const recaptchaToken = await getRecaptchaToken();
      if (!recaptchaToken)
        throw new Error("Security verification failed.");

      const res = await fetch(`${backendUrl}/otp/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, otp, recaptchaToken }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      router.replace("/payment");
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
    const email = (localStorage.getItem("otpEmail") || "")
      .trim()
      .toLowerCase();

    if (!email) {
      router.replace("/signin");
      return;
    }

    try {
      setSending(true);
      setInfo("Resending code...");
      setError("");

      const recaptchaToken = await getRecaptchaToken();
      if (!recaptchaToken)
        throw new Error("Security verification failed.");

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
        onLoad={() => setRecaptchaLoaded(true)}
        onError={() =>
          setError("Failed to load security verification.")
        }
      />

      <div className="verify-form">
        <h1>Verify OTP</h1>

        {info && <div className="info-box">{info}</div>}
        {error && <div className="error-box">{error}</div>}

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

          <button type="submit" disabled={busy}>
            {busy ? "Verifying..." : "Verify"}
          </button>
        </form>

        <button
          type="button"
          onClick={handleResend}
          disabled={sending || cooldown > 0}
        >
          {sending
            ? "Sending..."
            : cooldown > 0
            ? `Resend in ${cooldown}s`
            : "Resend code"}
        </button>
      </div>
    </>
  );
}