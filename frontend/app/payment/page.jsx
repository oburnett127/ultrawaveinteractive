// app/payment/page.jsx
import SquarePaymentForm from "@/components/SquarePaymentForm";
import Protected from "@/components/Protected.jsx";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function PaymentPage() {
  return (
      <Protected>
        <main id="main-content">
          <SquarePaymentForm />
        </main>
      </Protected>
  );
}