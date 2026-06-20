// frontend/app/register/page.jsx
import RegisterForm from "@/components/RegisterForm";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function RegisterPage() {
  return (
    <section>
      <RegisterForm />
    </section>
  );
}
