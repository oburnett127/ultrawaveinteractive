"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function DentalCareLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Dental Care Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed dental care websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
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
              <div className={styles.leftAlignedHeading}><strong>Dental Care Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Patients anxious about choosing a dentist</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website does not build trust or professionalism</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard for patients to request appointments</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor local SEO rankings</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website not mobile-friendly</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficult to explain procedures/services clearly</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No online forms for new patients</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Weak branding and outdated design</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Competitors appear more modern</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Lack of testimonials or before/after visuals</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Slow-loading pages causing visitors to leave</li>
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