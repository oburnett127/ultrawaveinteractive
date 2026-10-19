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
            <h2 className={styles.leftAlignedHeading}>Marketing Pain Points:</h2>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <li className={styles.spaceBelow}>Website looks outdated and hurts credibility</li>
                <li className={styles.spaceBelow}>Difficulty converting visitors into leads</li>
                <li className={styles.spaceBelow}>Poor landing page performance for ad campaigns</li>
                <li className={styles.spaceBelow}>Slow website speed reducing conversion rates</li>              
                <li className={styles.spaceBelow}>Hard to showcase case studies and results</li>              
                <li className={styles.spaceBelow}>No clear CTA structure for generating consultations</li>              
                <li className={styles.spaceBelow}>Website not optimized for SEO or local search</li>              
                <li className={styles.spaceBelow}>Difficult to update content or campaigns quickly</li>              
                <li className={styles.spaceBelow}>Weak branding consistency across pages</li>              
                <li className={styles.spaceBelow}>Losing leads because forms are confusing or broken</li>              
                <li className={styles.spaceBelow}>Competitors appear more modern and trustworthy</li>              
              </ul>
          </div>

          <div className={styles.textBelow}>
            <h2>Websites for Many Types of Marketing Businesses</h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft} ${styles.spaceBelow}`}>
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
        </div>
      </section>
    </main>
  );
}