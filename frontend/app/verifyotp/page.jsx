// app/verifyotp/page.jsx
import VerifyOTPForm from "@/components/VerifyOTPForm";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function VerifyOTPPage() {
  return (
    <main id="main-content">
      <VerifyOTPForm />
    </main>
  );
}
