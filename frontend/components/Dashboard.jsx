import styles from "./Dashboard.jsx";
import { useRouter } from "next/navigation";

export default function Dashboard() {
  const router = useRouter();

  return (
    <div style={styles.container}>
      <h1 style={styles.heading}>Dashboard</h1>

      <div style={styles.buttonContainer}>
        <button
          style={styles.button}
          onClick={() => router.replace("/squarepaymentpage")}
        >
          Make Payment
        </button>

        <button
          style={styles.button}
          onClick={() => router.replace("/account/change-password")}
        >
          Change Password
        </button>
      </div>
    </div>
  );
}