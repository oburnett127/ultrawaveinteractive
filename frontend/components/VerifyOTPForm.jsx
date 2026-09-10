"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ensureRecaptcha, executeRecaptcha } from "@/lib/recaptcha.cjs";

const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
export default function VerifyOTPForm() {
  const router = useRouter();
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [ready, setReady] = useState(false);
  const [ceremony, setCeremony] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const inFlight = useRef(false);

  useEffect(() => {
    let mounted = true;
    // Reading status never creates a ceremony, sends email, or changes cooldown.
    async function resume() {
      try {
        const res = await fetch("/api/otp/status", { credentials: "include", cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error("Your verification session is unavailable or expired. Sign in again.");
        if (mounted) { setCeremony(data); setCooldown(data.cooldownRemaining); }
      } catch (err) { if (mounted) setError(err.message); }
    }
    resume();
    ensureRecaptcha(siteKey).then(() => { if (mounted) setReady(true); }, err => { if (mounted) setError(err.message); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(n => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function request(path, body) {
    const res = await fetch(path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 429) setCooldown(Number(res.headers.get("Retry-After")) || 30);
      if (res.status === 401) setCeremony(null);
      throw new Error(data.error || "Unable to complete verification. Please try again.");
    }
    return data;
  }

  async function perform(operation) {
    if (inFlight.current || !ready || !ceremony) return;
    inFlight.current = true; setBusy(true); setError(""); setInfo("");
    try { await operation(); }
    catch (err) { setError(err.message); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function sendCode() {
    if (cooldown > 0) return;
    await perform(async () => {
      const recaptchaToken = await executeRecaptcha(siteKey, "otp");
      const { nonce } = await request("/api/otp/init", {});
      const data = await request("/api/otp/send", { nonce, recaptchaToken });
      if (!data.ok) throw new Error("Code delivery could not be confirmed. Please try again.");
      setCeremony(previous => ({ ...previous, codeSent: true }));
      setCooldown(data.cooldownRemaining);
      setInfo("We sent a 6-digit code to your email.");
    });
  }

  async function verify(event) {
    event.preventDefault();
    if (!/^\d{6}$/.test(otp)) { setError("Enter the 6-digit code."); return; }
    await perform(async () => {
      const recaptchaToken = await executeRecaptcha(siteKey, "otp");
      const data = await request("/api/auth/verify-otp", { code: otp, recaptchaToken });
      if (!data.ok || !data.authenticated) throw new Error("Sign-in could not be confirmed. Sign in again.");
      window.dispatchEvent(new Event("auth-changed"));
      router.replace("/dashboard");
    });
  }

  return (
    <div className="verify-form">
      <h1>Verify OTP</h1>
      {!ready && !error && <p role="status">Loading verification...</p>}
      {ceremony && <p>{ceremony.codeSent ? "Enter your emailed code, or request another when available." : "Request a code to continue signing in."}</p>}
      {info && <div className="info-box" role="status">{info}</div>}
      {error && <div className="error-box" role="alert">{error}</div>}
      <form onSubmit={verify} className="verify-form-inner" noValidate>
        <label htmlFor="otp">6-digit code</label>
        <input id="otp" name="otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} className="verify-input" disabled={busy || !ceremony} />
        <button type="submit" disabled={busy || !ready || !ceremony}>{busy ? "Please wait..." : "Verify"}</button>
      </form>
      <button type="button" onClick={sendCode} disabled={busy || !ready || !ceremony || cooldown > 0}>
        {cooldown > 0 ? `Resend in ${cooldown}s` : ceremony?.codeSent ? "Resend code" : "Send code"}
      </button>
      <p><Link href="/signin">Back to sign in</Link></p>
    </div>
  );
}
