"use client";

import Link from 'next/link';
import styles from './ServicesLanding.module.css';
import Image from 'next/image';

export default function MarketingLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Marketing Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed marketing websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
      <section className={styles.contentSection}>
        <div className={styles.container}>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/meeting.webp"
              alt="People in a meeting smiling."
              width={1000}
              height={654}
              className={styles.leftImage}
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Marketing Businesses</p>
          <ul className={`${styles.unorderedList} ${styles.textBelow}`}>
            <li className={styles.ulItem}>Digital Marketing Agencies</li>
            <li className={styles.ulItem}>SEO Agencies</li>
            <li className={styles.ulItem}>Social Media Marketing Comapnies</li>
            <li className={styles.ulItem}>PPC Advertising Agencies</li>
            <li className={styles.ulItem}>Branding Agencies</li>
            <li className={styles.ulItem}>Content Marketing Firms</li>
            <li className={styles.ulItem}>Email Marketing Agencies</li>
            <li className={styles.ulItem}>Influencer Marketing Comapnies</li>
            <li className={styles.ulItem}>Video Marketing Agencies</li>
            <li className={styles.ulItem}>Web Design Agencies</li>
            <li className={styles.ulItem}>Creative Agencies</li>
            <li className={styles.ulItem}>Public Relations Firms</li>
            <li className={styles.ulItem}>Marketing Consultants</li>
            <li className={styles.ulItem}>Lead Generation Agencies</li>
            <li className={styles.ulItem}>Conversation Rate Optimization Agencies</li>
            <li className={styles.ulItem}>Local Marketing Companies</li>
            <li className={styles.ulItem}>B2B Marketing Firms</li>
            <li className={styles.ulItem}>Real Estate Marketing Agencies</li>
            <li className={styles.ulItem}>Healthcare Marketing Agencies</li>
            <li className={styles.ulItem}>Law Firm Marketing Agencies</li>
          </ul>       
        </div>
        <div className={styles.container}>
          <div className={styles.textOnRight}>
              <div className={styles.leftAlignedHeading}><strong>Marketing Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Website looks outdated and hurts credibility</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficulty converting visitors into leads</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor landing page performance for ad campaigns</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Slow website speed reducing conversion rates</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to showcase case studies and results</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li>No clear CTA structure for generating consultations</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website not optimized for SEO or local search</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficult to update content or campaigns quickly</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li>Weak branding consistency across pages</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li>Losing leads because forms are confusing or broken</li>              
                </div>
                <div className={styles.spaceBelow}>
                  <li>Competitors appear more modern and trustworthy</li>              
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