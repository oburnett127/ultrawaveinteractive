import ResetPasswordForm from "@/components/ResetPasswordForm.jsx";

export const metadata = {
  referrer: "no-referrer",
  robots: { index: false, follow: false },
  title: "Reset Password | Ultrawave Interactive",
  description: "Create a new password for your Ultrawave Interactive account.",
};

export default async function ResetPasswordPage({ params }) {
  const resolvedParams = await params;

  return <ResetPasswordForm token={resolvedParams.token || ""} />;
}