import Image from "next/image";
import Link from "next/link";
import styles from "../Portfolio.module.css";

export default function ProjectCard({ project }) {
  const hero = project.screenshots[0];
  return (
    <article className={styles.card}>
      <Link href={`/portfolio/${project.slug}`} className={styles.cardImageLink} aria-label={`View ${project.title} project`}>
        <Image src={hero.src} alt={hero.alt} width={hero.width} height={hero.height} className={styles.cardImage} sizes="(max-width: 640px) 94vw, (max-width: 1100px) 46vw, 30vw" />
      </Link>
      <div className={styles.cardBody}>
        <span className={styles.label}>{project.label}</span>
        <h3><Link href={`/portfolio/${project.slug}`}>{project.title}</Link></h3>
        <p className={styles.industry}>{project.industry}</p>
        <p>{project.description}</p>
      </div>
    </article>
  );
}
