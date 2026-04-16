"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";

export default function VerifyOTPForm() {
  const router = useRouter();
  const { update } = useSession();

  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [recaptchaLoaded, setRecaptchaLoaded] = useState(false);
  const [nonce, setNonce] = useState(null);

  const didSendRef = useRef(false);

  const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
  const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  console.log("🔥 VerifyOTPForm RENDERED");

  // -----------------------------------------------------
  // Load reCAPTCHA script
  // -----------------------------------------------------
  useEffect(() => {
    if (!SITE_KEY) return;

    if (document.querySelector("#recaptcha-script")) {
      waitForRecaptcha();
      return;
    }

    const script = document.createElement("script");
    script.id = "recaptcha-script";
    script.src = `https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`;
    script.async = true;
    script.defer = true;

    script.onload = waitForRecaptcha;
    script.onerror = () =>
      setError("Failed to load security verification.");

    document.body.appendChild(script);

    function waitForRecaptcha() {
      const interval = setInterval(() => {
        if (window.grecaptcha?.execute) {
          setRecaptchaLoaded(true);
          clearInterval(interval);
        }
      }, 100);
    }
  }, [SITE_KEY]);

  // -----------------------------------------------------
  // STEP 1: Get nonce from backend
  // -----------------------------------------------------
  useEffect(() => {
  console.log("🔥 STEP 1 EFFECT RUNNING");

  (async () => {
    try {
      console.log("➡️ Calling /otp/start");

      const res = await fetch(`${backendUrl}/otp/start`, {
        method: "POST",
        credentials: "include",
      });

      console.log("⬅️ /otp/start response status:", res.status);

      const data = await res.json().catch(() => ({}));
      console.log("⬅️ /otp/start data:", data);

      if (!res.ok) {
        throw new Error(data.error || "OTP start failed");
      }

      console.log("✅ NONCE RECEIVED:", data.nonce);
      setNonce(data.nonce);

    } catch (err) {
      console.error("❌ OTP START FAILED:", err);
      setError(err.message || "Failed to start OTP session.");
    }
  })();
}, []); // ✅ IMPORTANT: run ONCE, not tied to recaptcha

  // -----------------------------------------------------
  // STEP 2: Send OTP (ONLY here)
  // -----------------------------------------------------
  useEffect(() => {
    if (!recaptchaLoaded || !nonce) return;
    if (didSendRef.current) return;

    didSendRef.current = true;

    (async () => {
      try {
        setSending(true);
        setInfo("Sending code...");
        setError("");

        const token = await window.grecaptcha.execute(SITE_KEY, {
          action: "otp",
        });

        const res = await fetch(`${backendUrl}/otp/send`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recaptchaToken: token,
            nonce,
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        setInfo("We sent a 6-digit code to your email.");
        setCooldown(30);
      } catch (err) {
        didSendRef.current = false;
        setError(err.message || "Failed to send OTP.");
      } finally {
        setSending(false);
      }
    })();
  }, [recaptchaLoaded, nonce]);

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
      const token = await window.grecaptcha.execute(SITE_KEY, {
        action: "otp",
      });

      const res = await fetch(`${backendUrl}/otp/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          otp,
          recaptchaToken: token,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "OTP verification failed.");
      }

      const statusRes = await fetch(`${backendUrl}/auth/status`, {
        method: "POST",
        credentials: "include",
      });

      const status = await statusRes.json();

      await update({
        otpVerified: status.otpVerified,
      });

      await new Promise((r) => setTimeout(r, 100));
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
    if (!nonce) return;

    try {
      setSending(true);
      setInfo("Resending code...");
      setError("");

      const token = await window.grecaptcha.execute(SITE_KEY, {
        action: "otp",
      });

      const res = await fetch(`${backendUrl}/otp/send`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recaptchaToken: token,
          nonce,
        }),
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