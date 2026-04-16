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

    let token = null;

    if (window.grecaptcha) {
      await window.grecaptcha.ready(() => {});
      token = await window.grecaptcha.execute(SITE_KEY, {
        action: "login",
      });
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

      // optional for now
      if (!token) {
        console.warn("⚠️ recaptcha not available, continuing anyway");
      }

      const res = await fetch(`${backendUrl}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include", // 🔥 REQUIRED
        body: JSON.stringify({
          email,
          password,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setErr(data.error || "Login failed");
        return;
      }

      // ✅ NOW cookie is stored in browser
      console.log("➡️ Redirecting to /verifyotp");
      router.replace("/verifyotp");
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
          type="submit"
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