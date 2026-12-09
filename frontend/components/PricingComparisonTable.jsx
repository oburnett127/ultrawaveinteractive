import styles from "./PricingComparisonTable.module.css";

const rows = [
  {
    label: "Business website development price:",
    price: "Free for a limited time",
  },
  {
    label: "Web app and mobile app development price:",
    price: "Free for a limited time",
  }
];

export default function PricingComparisonTable() {
  return (
    <section className={styles.section}>
      <h2 className={styles.heading}>Pricing</h2>

      <div className={styles.tableWrapper}>
        <table className={styles.comparisonTable}>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>{row.label}</td>
                <td>{row.price}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}