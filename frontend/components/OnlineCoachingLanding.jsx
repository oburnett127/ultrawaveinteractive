"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function OnlineCoachingLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Online Coaching Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed online coaching websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      <section className={styles.contentSection}>
        <div className={styles.container}>
            <div className={styles.leftImageContainer}>
              <Image
                src="/images/ladyatcomputer.webp"
                alt="Two Lawyers in a meeting."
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
              <h2 className={styles.leftAlignedHeading}>Online Coaching Pain Points:</h2>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <li className={styles.spaceBelow}>Hard to establish trust online</li>
                <li className={styles.spaceBelow}>Visitors leave without booking consultations</li>
                <li className={styles.spaceBelow}>Difficulty showcasing testimonials and success stories</li>
                <li className={styles.spaceBelow}>No scheduling or booking system</li>
                <li className={styles.spaceBelow}>Website does not clearly explain coaching services</li>
                <li className={styles.spaceBelow}>Weak personal branding</li>
                <li className={styles.spaceBelow}>Mobile experience is poor</li>
                <li className={styles.spaceBelow}>No lead capture funnel or email collection</li>
                <li className={styles.spaceBelow}>Hard to sell courses or coaching packages</li>
                <li className={styles.spaceBelow}>Social media traffic does not convert into clients</li>
                <li className={styles.spaceBelow}>Website feels generic instead of personal</li>
              </ul>
            </div>

          <div className={styles.textBelow}>
            <h2>Websites for Many Types of Online Coaching Businesses</h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft} ${styles.spaceBelow}`}>
              <li className={styles.ulItem}>Business Coaches</li>
              <li className={styles.ulItem}>Life Coaches</li>
              <li className={styles.ulItem}>Fitness Coaches</li>
              <li className={styles.ulItem}>Nutrition Coaches</li>
              <li className={styles.ulItem}>Executive Coaches</li>
              <li className={styles.ulItem}>Career Coaches</li>
              <li className={styles.ulItem}>Relationship Coaches</li>
              <li className={styles.ulItem}>Mindset Coaches</li>
              <li className={styles.ulItem}>Financial Coaches</li>
              <li className={styles.ulItem}>Leadership Coaches</li>
              <li className={styles.ulItem}>Wellness Coaches</li>
              <li className={styles.ulItem}>Spiritual Coaches</li>
              <li className={styles.ulItem}>Sales Coaches</li>
              <li className={styles.ulItem}>Productivity Coaches</li>
              <li className={styles.ulItem}>Public Speaking Coaches</li>
              <li className={styles.ulItem}>ADHD Coaches</li>
              <li className={styles.ulItem}>Accountability Coaches</li>
              <li className={styles.ulItem}>Entrepreneurship Coaches</li>
              <li className={styles.ulItem}>Online Course Creators</li>
              <li className={styles.ulItem}>Personal Development Coaches</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}