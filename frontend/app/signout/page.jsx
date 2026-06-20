// app/signout/page.jsx
import SignOutConfirm from "@/components/SignOutConfirm";
import Protected from "@/components/Protected";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function SignOutPage() {
  return (
    <Protected>
      <main id="main-content" className="signout-container">
        <SignOutConfirm />
      </main>
    </Protected>
  );
}
