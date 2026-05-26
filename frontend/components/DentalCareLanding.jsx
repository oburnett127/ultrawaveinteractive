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
              src="/images/dentalhygienist.webp"
              alt="Dental hygienist cleaning a man's teeth."
              width={1000}
              height={654}
              className={styles.leftImage}
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Dental Care Practices</p>
          <ul className={`${styles.unorderedList} ${styles.textBelow}`}>
            <li className={styles.ulItem}>General Dentists</li>
            <li className={styles.ulItem}>Costmetic Dentists</li>
            <li className={styles.ulItem}>Family Dental Clinics</li>
            <li className={styles.ulItem}>Pediatric Dentists</li>
            <li className={styles.ulItem}>Orthodontists</li>
            <li className={styles.ulItem}>Emergency Dental Clinics</li>
            <li className={styles.ulItem}>Dental Implant Specialists</li>
            <li className={styles.ulItem}>Oral Surgeons</li>
            <li className={styles.ulItem}>Periodontists</li>
            <li className={styles.ulItem}>Endodontists</li>
            <li className={styles.ulItem}>Prosthodontists</li>
            <li className={styles.ulItem}>TeethWhitening Clinics</li>
            <li className={styles.ulItem}>Dental Hygienists</li>
            <li className={styles.ulItem}>Holistic Dental Practices</li>
            <li className={styles.ulItem}>Mobile Dental Clinics</li>
            <li className={styles.ulItem}>Senior Dental Care Providers</li>
            <li className={styles.ulItem}>TMJ Specialists</li>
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