"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";

export default function Protected({ children, otpRequired = false }) {
  const router = useRouter();
  const pathname = usePathname();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_BASE_URL}/auth/status`,
          {
            method: "POST",
            credentials: "include",
          }
        );

        if (!res.ok) {
          if (!pathname.startsWith("/verifyotp")) {
            console.log('inner if is true');
            router.replace("/signin");
          }
          return;
        }

        const data = await res.json();

        if (
          otpRequired &&
          data?.otpVerified !== true &&
          !pathname.startsWith("/verifyotp")
        ) {
          router.replace("/verifyotp");
          return;
        }

        if (mounted) setAllowed(true);
      } catch {
        router.replace("/signin");
      }
    })();

    return () => {
      mounted = false;
    };
  }, [otpRequired, pathname, router]);

  if (!allowed) return null;

  return <>{children}</>;
}