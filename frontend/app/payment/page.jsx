// app/payment/page.jsx
import { redirect } from "next/navigation";
import SquarePaymentPage from "@/components/SquarePaymentPage";
import { useSession } from "next-auth/react";

// 🚀 Server Component (default in App Router)
export default async function PaymentPage() {
  const { data: session, status } = useSession();

  // ❌ Not logged in
  if (!session) {
    redirect("/signin");
  }

  useEffect(() => {
    if (status === "loading") return;

    if (!session?.user?.otpVerified) {
      router.replace("/verifyotp");
    }
  }, [session, status]);

  // ✅ Auth + OTP verified
  return (
    <main id="main-content">
      <SquarePaymentPage session={session} />
    </main>
  );
}