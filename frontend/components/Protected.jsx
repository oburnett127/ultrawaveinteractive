"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function Protected({ children }) {
  const router = useRouter();

  const [allowed, setAllowed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    async function checkAuth() {
      try {
        const res = await fetch("/api/auth/me", {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        });

        if (res.status === 401) {
          console.log("Protected: 401 from /api/auth/me");
          router.replace("/signin");
          return;
        }

        if (!res.ok) {
          console.log("Protected: non-OK response from /api/auth/me:", res.status);
          throw new Error("Auth check failed");
        }

        const data = await res.json();
        console.log("Protected: auth check passed:", data);

        if (!isMounted) return;

        setAllowed(true);
        setLoading(false);
      } catch (err) {
        console.error("Protected error:", err);

        if (isMounted) {
          router.replace("/signin");
        }
      }
    }

    checkAuth();

    return () => {
      isMounted = false;
    };
  }, [router]);

  if (loading) return null;

  return allowed ? children : null;
}