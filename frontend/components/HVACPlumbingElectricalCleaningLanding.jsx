"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function HVACPlumbingElectricalCleaningLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional HVAC/Plumbing/Electrical/Cleaning Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed HVAC/plumbing/electrical/cleaning websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
      <section className={styles.contentSection}>
        <div className={styles.container}>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/lawyersmeeting.webp"
              alt="Two Lawyers in a meeting."
              width={1000}
              height={654}
              className={styles.leftImage}
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Law Firms</p>
          <ul className={`${styles.unorderedList} ${styles.textBelow}`}>
            <li className={styles.ulItem}>Personal Injury</li>
            <li className={styles.ulItem}>Family Law</li>
            <li className={styles.ulItem}>Criminal Defense</li>
            <li className={styles.ulItem}>Immigration</li>
            <li className={styles.ulItem}>Estate Planning</li>
            <li className={styles.ulItem}>Bankruptcy</li>
            <li className={styles.ulItem}>Business Law</li>
            <li className={styles.ulItem}>Employment Law</li>
            <li className={styles.ulItem}>Real Estate Law</li>
          </ul>       
        </div>
        <div className={styles.container}>
          <div className={styles.textOnRight}>
              <div className={styles.leftAlignedHeading}><strong>HVAC/Plumbing/Electrical/Cleaning Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Not appearing in local Google searches</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Losing leads to competitors with better websites</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Customers cannot quickly request service</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor mobile experience</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Slow-loading website</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No emergency service call CTA</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to showcase reviews and trustworthiness</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website looks outdated</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No clear service area information</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Weak SEO for local searches</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficult for customers to contact the business quickly</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website not generating enough phone calls</li>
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