import styles from "./PricingComparisonTable.module.css";

const rows = [
  {
    starter: "3-5 pages",
    business: "10+ pages",
  },
  {
    starter: "Contact form",
    business: "Advanced forms",
  },
  {
    starter: "Basic design",
    business: "Custom design",
  },
  {
    starter: "Mobile responsive",
    business: "Performance optimized",
  },
  {
    starter: "No backend features",
    business: "Custom functionality",
  },
  {
    starter: "Starting at $800 (one time flat fee)",
    business: "Starting at $2,500 (one time flat fee)",
  },
];

export default function PricingComparisonTable() {
  return (
    <section className={styles.section}>
      <h2 className={styles.heading}>Pricing: Starter vs. Custom Business Website Comparison</h2>

      <p className={styles.intro}>
        A comparison of the pricing and features of a starter website vs. a custom business website
      </p>

      <div className={styles.tableWrapper}>
        <table className={styles.comparisonTable}>
          <thead>
            <tr>
              <th>Starter Website</th>
              <th>Custom Business Website</th>
            </tr>
          </thead>

          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>{row.starter}</td>
                <td>{row.business}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}