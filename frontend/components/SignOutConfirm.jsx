"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { logout } from "@/lib/accountApi.cjs";
import "@/app/signout/signout.css";

export default function SignOutConfirm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function handleSignOut() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await logout();
      window.dispatchEvent(new Event("auth-changed"));
      router.replace("/signin");
      router.refresh();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return (
    <>
      <h1>Are you sure you want to sign out?</h1>
      {error && <p role="alert">{error}</p>}
      <button type="button" className="signout-button" onClick={handleSignOut} disabled={busy}>
        {busy ? "Signing out..." : "Sign Out"}
      </button>
    </>
  );
}
