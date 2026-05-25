"use client";

import Link from 'next/link';
import styles from './LawFirmsLanding.module.css';
import Image from 'next/image';

export default function LawFirmsLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Law Firm Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed law firm websites focused on credibility, visibility, and helping potential clients contact your firm.</p>
      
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
              <div className={styles.leftAlignedHeading}><strong>Law Firm Pain Points:</strong></div>
              
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Poor Mobile Experience</strong></li>
                  <li>Many law firm websites are difficult to use on phones, causing potential clients to leave quickly.</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Slow Website Speed</strong></li>
                  <li>Slow-loading pages can reduce trust and hurt Google rankings.</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Outdated Design</strong></li>
                  <li>An outdated website can make a law firm appear less established or less trustworthy.</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Lack of Clear Calls-to-Action</strong></li>
                  <li>Visitors often cannot quickly find how to contact the firm or request a consultation.</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Weak Local SEO</strong></li>
                  <li>Many firms are difficult to find in Google searches for local legal services.</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Generic Template Websites</strong></li>
                  <li>Cookie-cutter websites often fail to communicate what makes a law firm different.</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Difficult Maintenance</strong></li>
                  <li>Some websites become difficult or expensive to update over time.</li>              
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