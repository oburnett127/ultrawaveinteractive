"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function Protected({ children }) {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_BASE_URL}/api/auth/me`,
          {
            method: "GET",
            credentials: "include",
          }
        );

        // ❌ Not authenticated
        if (res.status === 401) {
          router.replace("/signin");
          return;
        }

        // ❌ Unexpected error
        if (!res.ok) {
          router.replace("/signin");
          return;
        }

        // ✅ Authenticated
        if (mounted) {
          setAllowed(true);
        }
      } catch (err) {
        console.error("Auth check failed:", err);
        router.replace("/signin");
      }
    })();

    return () => {
      mounted = false;
    };
  }, [router]);

  if (!allowed) return null;

  return <>{children}</>;
}