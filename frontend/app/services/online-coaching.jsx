// app/signin/page.jsx
import SignInForm from "@/components/SignInForm.jsx";
import Protected from "@/components/Protected.jsx";

export const metadata = {
  title: "Sign In | Ultrawave Interactive",
  description: "Sign in to your Ultrawave Interactive account.",
};

export default async function SignInPage() {
  return (
      <main id="main-content">
        <SignInForm />
      </main>
  );
}
