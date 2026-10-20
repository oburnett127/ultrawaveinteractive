import Link from "next/link";
import ScreenshotGallery from "./ScreenshotGallery.jsx";
import styles from "../Portfolio.module.css";

export default function ProjectDetail({ project }) {
  return (
    <div className={styles.portfolioPage}>
      <Link href="/portfolio" className={styles.backLink}>← Back to portfolio</Link>
      <header className={styles.detailHeader}>
        <span className={styles.label}>{project.label}</span>
        <h1>{project.title}</h1>
        <p className={styles.industry}>{project.industry}</p>
        <p>{project.description}</p>
        {!project.features && <p className={styles.note}>An AI-assisted design exploration, not a completed client engagement. These labeled placeholders will be replaced with concept screenshots.</p>}
      </header>
      <ScreenshotGallery screenshots={project.screenshots} />
      {project.features && <section className={styles.section} aria-labelledby="features-title">
        <h2 id="features-title">Asset Management and Inventory System</h2>
        <ul className={styles.features}>{project.features.map((feature) => <li key={feature.title}><strong>{feature.title}</strong><p>{feature.description}</p></li>)}</ul>
      </section>}
      <Link href="/portfolio" className={styles.backLink}>← Back to portfolio</Link>
    </div>
  );
}
