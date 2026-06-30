// frontend/app/reset-password/page.jsx

import ResetPasswordForm from "@/components/ResetPasswordForm";

export const metadata = {
  title: "Reset Password | Ultrawave Interactive",
  description: "Create a new password for your Ultrawave Interactive account.",
};

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}