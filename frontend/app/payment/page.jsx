// app/payment/page.jsx
import SquarePaymentForm from "@/components/SquarePaymentForm";
import Protected from "@/components/Protected.jsx";

export default async function PaymentPage() {
  return (
      <Protected>
        <main id="main-content">
          <SquarePaymentForm />
        </main>
      </Protected>
  );
}