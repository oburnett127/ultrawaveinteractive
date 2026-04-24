"use client";

import { useEffect, useState } from "react";

export default function Protected({ children }) {
  const [allowed, setAllowed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    async function checkAuth() {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_BASE_URL}/auth/me`, {
          method: "POST",
          credentials: "include",
        });

        if (res.status === 401) {
          window.location.href = "/signin";
          return;
        }

        if (!res.ok) {
          throw new Error("Auth check failed");
        }

        if (isMounted) {
          setAllowed(true);
          setLoading(false);
        }
      } catch (err) {
        console.error("Protected error:", err);
        window.location.href = "/signin";
      }
    }

    checkAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  if (loading) return null;

  return allowed ? children : null;
}