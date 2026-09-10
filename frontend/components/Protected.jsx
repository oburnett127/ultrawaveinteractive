"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { currentUser } from "@/lib/accountApi.cjs";

export default function Protected({ children }) {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let mounted = true;
    let sequence = 0;
    async function checkAuth() {
      const current = ++sequence;
      try {
        const user = await currentUser();
        if (!mounted || current !== sequence) return;
        setError("");
        setAllowed(Boolean(user));
        if (!user) router.replace("/signin");
      } catch (err) {
        if (mounted && current === sequence) { setAllowed(false); setError(err.message); }
      }
    }
    checkAuth();
    window.addEventListener("auth-changed", checkAuth);
    return () => { mounted = false; window.removeEventListener("auth-changed", checkAuth); };
  }, [router]);
  if (error) return <p role="alert">{error} Refresh to retry.</p>;
  return allowed ? children : null;
}
