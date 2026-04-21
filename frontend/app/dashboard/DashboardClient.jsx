"use client";

import Protected from "@/components/Protected";
import Dashboard from "@/components/Dashboard";

export default function DashboardClient() {
  return (
    <Protected>
      <main id="main-content">
        <Dashboard />
      </main>
    </Protected>
  );
}
