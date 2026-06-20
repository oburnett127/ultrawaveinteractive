// app/dashboard/page.jsx
import DashboardClient from "./DashboardClient";
import Protected from "@/components/Protected.jsx";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function DashboardPage() {
return (
    <Protected>
      <DashboardClient />
    </Protected>
  );
}
