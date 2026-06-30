// frontend/app/forgot-password/page.jsx

import ForgotPasswordForm from "@/components/ForgotPasswordForm";

export const metadata = {
  title: "Forgot Password | Ultrawave Interactive",
  description: "Reset your Ultrawave Interactive account password.",
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}