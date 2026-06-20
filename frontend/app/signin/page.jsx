// app/signin/page.jsx
import SignInForm from "@/components/SignInForm.jsx";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function SignInPage() {
  return (
      <>
        <main id="main-content">
          <SignInForm />
        </main>
      </>
  );
}
