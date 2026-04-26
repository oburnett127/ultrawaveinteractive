"use client";

import { useEffect, useState } from "react";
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

  const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  useEffect(() => {
    async function initAndSend() {
      try {
        const res = await fetch(`${backendUrl}/otp/init`, {
          method: "POST",
          credentials: "include",
        });

        const data = await res.json();

        if (!res.ok || !data?.nonce) {
          throw new Error(data.error || "Failed to initialize OTP");
        }

        setNonce(data.nonce);

        // ✅ immediately send OTP AFTER nonce is ready
        await sendOtpWithNonce(data.nonce);
      } catch (err) {
        console.error("OTP init error:", err);
        setError(err.message || "Failed to initialize OTP.");
      }
    }

    // helper to avoid stale state issue
    async function sendOtpWithNonce(nonceValue) {
      try {
        setSending(true);
        setInfo("Sending code...");
        setError("");

        let recaptchaToken = null;

        if (window.grecaptcha && SITE_KEY) {
          recaptchaToken = await new Promise((resolve, reject) => {
            window.grecaptcha.ready(() => {
              window.grecaptcha
                .execute(SITE_KEY, { action: "otp" })
                .then(resolve)
                .catch(reject);
            });
          });
        }

        const res = await fetch(`${backendUrl}/otp/send`, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            recaptchaToken,
            nonce: nonceValue, // ✅ use fresh nonce
          }),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          throw new Error(data.error || "Failed to send OTP");
        }

        setInfo("We sent a 6-digit code to your email.");
        setCooldown(30);
      } catch (err) {
        setError(err.message || "Failed to send OTP.");
      } finally {
        setSending(false);
      }
    }

    initAndSend();
  }, [backendUrl]);

  // -----------------------------------------------------
  // Send OTP automatically on page load
  // -----------------------------------------------------
  // useEffect(() => {
  //   (async () => {
  //     try {
  //       setSending(true);
  //       setInfo("Sending code...");
  //       setError("");

  //       const res = await fetch(`${backendUrl}/otp/send`, {
  //         method: "POST",
  //         credentials: "include",
  //       });

  //       const data = await res.json().catch(() => ({}));

  //       if (!res.ok) {
  //         throw new Error(data.error || "Failed to send OTP");
  //       }

  //       setInfo("We sent a 6-digit code to your email.");
  //       setCooldown(30);
  //     } catch (err) {
  //       console.error("OTP send error:", err);
  //       setError(err.message || "Failed to send OTP.");
  //     } finally {
  //       setSending(false);
  //     }
  //   })();
  // }, [backendUrl]);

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
      const res = await fetch(`${backendUrl}/auth/verify-otp`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: otp,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "OTP verification failed");
      }

      // ✅ User is now fully authenticated
      router.push("/dashboard");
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
    try {
      const res = await fetch(`${backendUrl}/otp/init`, {
        method: "POST",
        credentials: "include",
      });

      const data = await res.json();

      if (!res.ok || !data?.nonce) {
        throw new Error("Failed to refresh nonce");
      }

      setNonce(data.nonce);

      await sendOtpWithNonce(data.nonce);
    } catch (err) {
      setError(err.message || "Failed to resend OTP.");
    }
  }

  async function sendOtp() {
    if (!nonce) {
      setError("Security token not ready. Please try again.");
      return;
    }

    try {
      setSending(true);
      setInfo("Sending code...");
      setError("");

      // ✅ get reCAPTCHA token
      let recaptchaToken = null;

      if (window.grecaptcha && SITE_KEY) {
        recaptchaToken = await new Promise((resolve, reject) => {
          window.grecaptcha.ready(() => {
            window.grecaptcha
              .execute(SITE_KEY, { action: "otp" })
              .then(resolve)
              .catch(reject);
          });
        });
      }

      const res = await fetch(`${backendUrl}/otp/send`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recaptchaToken,
          nonce, // ✅ CRITICAL
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "Failed to send OTP");
      }

      setInfo("We sent a 6-digit code to your email.");
      setCooldown(30);
    } catch (err) {
      console.error("OTP send error:", err);
      setError(err.message || "Failed to send OTP.");
    } finally {
      setSending(false);
    }
  }

  return (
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
  );
}