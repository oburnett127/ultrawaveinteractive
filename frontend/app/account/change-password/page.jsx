//new version
import ChangePasswordClient from "../../../components/ChangePasswordClient";
import Protected from "@/components/Protected.jsx";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ChangePasswordPage() {
  return (
    <Protected>
      <ChangePasswordClient />
    </Protected>
  );
}
