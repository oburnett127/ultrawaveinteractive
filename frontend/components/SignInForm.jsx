"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { useRouter } from "next/navigation";

const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

export default function SignInForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [nonce, setNonce] = useState(null);
  const router = useRouter();

  const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  async function handleSubmit(e) {
    e.preventDefault();
    setErr("");

    if (loading) return;

    if (!window.grecaptcha) {
      setErr("reCAPTCHA failed to load. Please refresh the page.");
      return;
    }

    if (!email.trim() || !password.trim()) {
      setErr("Email and password are required.");
      return;
    }

    setLoading(true);

    try {
      await window.grecaptcha.ready(() => {});
      const token = await window.grecaptcha.execute(SITE_KEY, {
        action: "login",
      });

      if (!token) {
        setErr("Unable to verify reCAPTCHA. Please try again.");
        return;
      }

      const result = await signIn("credentials", {
        redirect: false,
        email,
        password,
        recaptchaToken: token,
        callbackUrl: "/verifyotp",
      });

      if (!result) {
        setErr("Something went wrong. Please try again.");
        return;
      }

      if (result.error) {
        setErr(result.error);
        return;
      }

      const res = await fetch(`${backendUrl}/otp/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email }),
      });

      const data = await res.json();

      setNonce(data.nonce); // store in React state (NOT localStorage)

      await fetch("/otp/send", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recaptchaToken,
          nonce, // ✅ required now
        }),
      });

      router.replace(result.url || "/verifyotp");
    } catch (error) {
      //logger.error("[Login] Unexpected error:", error);
      setErr("Login failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="signin-form" noValidate>
      <h1>Sign in</h1>

      <label htmlFor="email">Email</label>
      <input
        id="email"
        type="email"
        disabled={loading}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="signin-input"
        autoComplete="email"
      />

      <label htmlFor="password">Password</label>
      <div className="inputWrapper">
        <input
          id="password"
          type={showPassword ? "text" : "password"}
          disabled={loading}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="passwordInput"
          autoComplete="current-password"
        />

        <button
          type="button"
          onClick={() => setShowPassword((p) => !p)}
          className="passwordEye"
          aria-label={showPassword ? "Hide password" : "Show password"}
        >
          {showPassword ? <VisibilityOff /> : <Visibility />}
        </button>
      </div>

      <button type="submit" disabled={loading}>
        {loading ? "Signing in..." : "Sign in"}
      </button>

      {err && <p className="signin-error">⚠️ {err}</p>}
    </form>
  );
}