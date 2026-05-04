import styles from "./Dashboard.module.css";
import { useRouter } from "next/navigation";

export default function Dashboard() {
  const router = useRouter();

  return (
    <div className={styles.container}>
      <h1 className={styles.heading}>Dashboard</h1>

      <div className={styles.buttonContainer}>
        <button
          className={styles.button}
          onClick={() => router.replace("/payment")}
        >
          Make Payment
        </button>

        <button
          className={styles.button}
          onClick={() => router.replace("/account/change-password")}
        >
          Change Password
        </button>
      </div>
    </div>
  );
}