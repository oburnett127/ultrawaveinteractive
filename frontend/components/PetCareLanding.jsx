"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function PetCareLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Pet Care Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed pet care websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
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
              <div className={styles.leftAlignedHeading}><strong>Pet Care Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Hard to build trust with pet owners</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website looks outdated or unprofessional</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No easy appointment scheduling</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficulty showing services clearly</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Missing customer reviews and testimonials</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor local SEO visibility</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website does not work well on mobile</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Customers cannot quickly find pricing or hours</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to showcase facility photos</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Losing bookings to competitors with better websites</li>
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