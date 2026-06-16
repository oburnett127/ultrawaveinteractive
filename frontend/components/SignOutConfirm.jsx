"use client";

import { useRouter } from "next/navigation";
import "@/app/signout/signout.css";

export default function SignOutConfirm() {
  const router = useRouter();

  async function handleSignOut() {
    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/auth/logout`,
        {
          method: "POST",
          credentials: "include",
        }
      );

      if (!response.ok) {
        throw new Error("Logout failed");
      }

      router.push("/");
      router.refresh();
    } catch (err) {
      console.error("Sign out error:", err);
    }
  }

  return (
    <>
      <h1>Are you sure you want to sign out?</h1>

      <button
        type="button"
        className="signout-button"
        onClick={handleSignOut}
      >
        Sign Out
      </button>
    </>
  );
}