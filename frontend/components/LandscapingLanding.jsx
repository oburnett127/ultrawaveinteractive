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
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Landscaping Businesses</p>
          <ul className={`${styles.unorderedList} ${styles.textBelow}`}>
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
        <div className={styles.container}>
          <div className={styles.textOnRight}>
              <div className={styles.leftAlignedHeading}><strong>Landscaping Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Difficult to showcase past projects visually</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website does not generate enough leads</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to stand out from competitors</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor local SEO visibility</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Customers cannot easily request estimates</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Weak mobile experience</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No gallery or project showcase</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Seasonal promotions are hard to update</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Slow website performance</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website does not communicate professionalism</li>
                </div>
              </ul>
            </div>
          </div>

          <div className={styles.buttonContainer}>
            <button className="button" type="submit">
              <Link href="/#contact-form">Request a free consultation</Link>
            </button>
            <button className="button" type="submit">
              <Link href="/#pricing">See pricing</Link>
            </button>
            <button className="button" type="submit">
              <Link href="/portfolio">View Portfolio</Link>
            </button>
          </div>
      </section>
    </main>
  );
}