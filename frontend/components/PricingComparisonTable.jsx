import styles from "./PricingComparisonTable.module.css";

const rows = [
  {
    label: "Business website development price:",
    price: "$2000 USD ($1000 up front and $1000 before deployment)",
  },
  {
    label: "Web app and mobile app development price:",
    price: "$5000 USD ($2500 up front and $2500 before deployment)",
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