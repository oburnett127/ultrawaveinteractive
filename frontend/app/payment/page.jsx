// app/payment/page.jsx
import SquarePaymentForm from "@/components/SquarePaymentForm";
import Protected from "@/components/Protected.jsx";

export default async function PaymentPage() {
  return (
      <Protected>
        <Script
            src="https://web.squarecdn.com/v1/square.js"
            strategy="afterInteractive"
          />
        <main id="main-content">
          <SquarePaymentForm />
        </main>
      </Protected>
  );
}