import Link from "next/link";
import ProjectCard from "./portfolio/ProjectCard.jsx";
import { conceptProjects, nsdoProject } from "./portfolio/projects.js";
import styles from "./Portfolio.module.css";

export default function Portfolio() {
  return (
    <div className={styles.portfolioPage}>
      <nav className={styles.buttonContainer} aria-label="Portfolio navigation">
        <Link href="/#contact" className="buttonLink">Email us / Request a free consultation</Link>
        <Link href="/#pricing" className="buttonLink">See pricing</Link>
      </nav>
      <header className={styles.pageHeader}>
        <h1>Portfolio</h1>
        <p>Website design possibilities and practical web applications.</p>
      </header>
      <section className={styles.section} aria-labelledby="websites-title">
        <h2 id="websites-title">Websites - AI Concept Designs</h2>
        <p className={styles.sectionIntro}>AI-assisted website concept designs created to demonstrate visual design possibilities, not completed client engagements. Screenshots are illustrative placeholders.</p>
        <div className={styles.projectGrid}>
          {conceptProjects.map((project) => <ProjectCard key={project.slug} project={project} />)}
        </div>
      </section>
      <section className={styles.section} aria-labelledby="webapps-title">
        <h2 id="webapps-title">Webapps</h2>
        <div className={styles.projectGrid}><ProjectCard project={nsdoProject} /></div>
      </section>
    </div>
  );
}
