import styles from "./CustomDevelopmentTable.module.css";

const rows = [
  {
    template: "Slower",
    custom: "Faster",
  },
  {
    template: "Generic design",
    custom: "Unique design",
  },
  {
    template: "Plugin-heavy",
    custom: "Leaner codebase",
  },
  {
    template: "Limited flexibility",
    custom: "Fully customizable",
  },
  {
    template: "Harder to scale",
    custom: "Easier to extend",
  },
];

export default function CustomDevelopmentTable() {
  return (
    <section className={styles.section}>
      <h2 className={styles.heading}>Why Custom Development?</h2>

      <p className={styles.intro}>
        Custom-developed websites are built specifically for your business,
        making them easier to customize, optimize, and expand over time.
      </p>

      <div className={styles.tableWrapper}>
        <table className={styles.comparisonTable}>
          <thead>
            <tr>
              <th>Template Builders</th>
              <th>Custom Development</th>
            </tr>
          </thead>

          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td className={styles.tableRow}>{row.template}</td>
                <td className={styles.tableRow}>{row.custom}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}