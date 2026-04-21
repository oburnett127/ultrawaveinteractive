//new version

"use client";

import ChangePasswordClient from "./ChangePasswordClient";
import Protected from "@/components/Protected.jsx";

export default async function ChangePasswordPage() {
  return (
    <Protected>
      <ChangePasswordClient />
    </Protected>
  );
}
