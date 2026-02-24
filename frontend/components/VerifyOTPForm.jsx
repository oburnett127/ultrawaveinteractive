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

  useEffect(() => {
    if (!SITE_KEY) return;

    // avoid duplicate script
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
  // Auto-send OTP on mount
  // -----------------------------------------------------
 useEffect(() => {
    if (!recaptchaLoaded) return;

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

    (async () => {
      try {
        //console.log("🚀 Triggering initial OTP send");

        setSending(true);
        setInfo("Sending code...");
        setError("");

        const recaptchaToken = await getRecaptchaToken();

        //console.log("🔐 recaptchaToken present:", !!recaptchaToken);

        if (!recaptchaToken) {
          throw new Error("Security verification failed to initialize.");
        }

        const res = await fetch(`${backendUrl}/otp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ recaptchaToken }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        setInfo("We sent a 6-digit code to your email.");
        setCooldown(30);
      } catch (err) {
        console.error("❌ OTP send failed:", err);
        didSendRef.current = false;
        setError(err.message || "Failed to send OTP.");
      } finally {
        setSending(false);
      }
    })();
  }, [recaptchaLoaded]); // ← IMPORTANT: keep deps minimal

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
      // const email = (localStorage.getItem("otpEmail") || "")
      //   .trim()
      //   .toLowerCase();

      


      if (!email) throw new Error("Missing email.");

      const recaptchaToken = await getRecaptchaToken();
      if (!recaptchaToken)
        throw new Error("Security verification failed.");

      const res = await fetch(`${backendUrl}/otp/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ otp, recaptchaToken }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      await update({ otpVerified: true }); // 🔥 THIS triggers jwt with trigger === "update"

      // small safety delay (helps with Next 15/16 timing)
      await new Promise((r) => setTimeout(r, 100));

      // const s = await getSession();
      // console.log("SESSION AFTER UPDATE:", s?.user?.otpVerified);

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