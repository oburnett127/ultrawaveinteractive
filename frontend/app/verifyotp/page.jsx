// app/verifyotp/page.jsx
import VerifyOTPForm from "@/components/VerifyOTPForm";

export const metadata = {
  title: "Verify OTP | Ultrawave Interactive",
};

export default function VerifyOTPPage() {
  return (
    <main id="main-content">
      <VerifyOTPForm />
    </main>
  );
}
