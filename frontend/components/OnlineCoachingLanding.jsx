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
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Online Coaching Businesses</p>
          <ul className={`${styles.unorderedList} ${styles.textBelow}`}>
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
        <div className={styles.container}>
          <div className={styles.textOnRight}>
              <div className={styles.leftAlignedHeading}><strong>Online Coaching Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Hard to establish trust online</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Visitors leave without booking consultations</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficulty showcasing testimonials and success stories</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No scheduling or booking system</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website does not clearly explain coaching services</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Weak personal branding</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Mobile experience is poor</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No lead capture funnel or email collection</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to sell courses or coaching packages</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Social media traffic does not convert into clients</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website feels generic instead of personal</li>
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