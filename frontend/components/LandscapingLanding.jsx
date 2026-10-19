"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function LandscapingLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Landscaping Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed landscaping websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      <section className={styles.contentSection}>
        <div className={styles.container}>
            <div className={styles.leftImageContainer}>
              <Image
                src="/images/gardener.webp"
                alt="Gardener sitting down near plants."
                width={1000}
                height={654}
                className={styles.leftImage}
                sizes="(max-width: 768px) 100vw, 1000px"
                loading="eager"
                priority
              />
            </div>
            <div className={styles.buttonContainer}>
              <Link href="/#contact" className="buttonLink">
                Email us / Request a free consultation
              </Link>
              <Link href="/#pricing" className="buttonLink">
                See pricing
              </Link>
              <Link href="/portfolio" className="buttonLink">
                View Portfolio
              </Link>
            </div>

            <div className={styles.textBelow}>
              <h2 className={styles.leftAlignedHeading}>Landscaping Pain Points:</h2>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft} ${styles.spaceBelow}`}>  
                <li className={styles.spaceBelow}>Difficult to showcase past projects visually</li>
                <li className={styles.spaceBelow}>Website does not generate enough leads</li>
                <li className={styles.spaceBelow}>Hard to stand out from competitors</li>
                <li className={styles.spaceBelow}>Poor local SEO visibility</li>
                <li className={styles.spaceBelow}>Customers cannot easily request estimates</li>
                <li className={styles.spaceBelow}>Weak mobile experience</li>
                <li className={styles.spaceBelow}>No gallery or project showcase</li>
                <li className={styles.spaceBelow}>Seasonal promotions are hard to update</li>
                <li className={styles.spaceBelow}>Slow website performance</li>
                <li className={styles.spaceBelow}>Website does not communicate professionalism</li>
              </ul>
            </div>

          <div className={styles.textBelow}>
            <h2>Websites for Many Types of Landscaping Businesses</h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft} ${styles.spaceBelow}`}>
              <li className={styles.ulItem}>Residential Lanscaping Companies</li>
              <li className={styles.ulItem}>Commercial Landscaping Services</li>
              <li className={styles.ulItem}>Lawn Care Businesses</li>
              <li className={styles.ulItem}>Landscape Design Companies</li>
              <li className={styles.ulItem}>Hardscaping Cotnractors</li>
              <li className={styles.ulItem}>Irrigation & Sprinler Copanies</li>
              <li className={styles.ulItem}>Tree Trimming Services</li>
              <li className={styles.ulItem}>Garden Design Businesses</li>
              <li className={styles.ulItem}>OUtdoor Lighting Installers</li>
              <li className={styles.ulItem}>Retaining Wall Contractors</li>
              <li className={styles.ulItem}>Sod Installation Companies</li>
              <li className={styles.ulItem}>Artificial Turf Installers</li>
              <li className={styles.ulItem}>Snow Removal Companies</li>
              <li className={styles.ulItem}>Patio & Deck Builders</li>
              <li className={styles.ulItem}>Mulching Services</li>
              <li className={styles.ulItem}>Lanscape Maintenance Providers</li>
              <li className={styles.ulItem}>Drainage & Grading Contractors</li>
              <li className={styles.ulItem}>Pond & Water Feature Installers</li>
              <li className={styles.ulItem}>Outdoor Living Space Designers</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}