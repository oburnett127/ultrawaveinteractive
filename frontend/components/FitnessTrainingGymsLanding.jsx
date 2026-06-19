"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function OnlineCoachingLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Fitness Training and Gym Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed fitness training and gym websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
      <section className={styles.contentSection}>
        <div className={styles.container}>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/peopleingym.webp"
              alt="Two Lawyers in a meeting."
              width={1000}
              height={654}
              className={styles.leftImage}
              sizes="(max-width: 768px) 90vw, 1000px"
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Fitness Training/Gym Businesses</p>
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
              <div className={styles.leftAlignedHeading}><strong>Fitness Training and Gym Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Low membership signups from the website</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website does not reflect gym atmosphere or energy</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to display class schedules</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor mobile experience for users on phones</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No online booking or membership signup</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Competitors rank higher on Google</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficulty showcasing transformations/testimonials</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Visitors cannot quickly find pricing information</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Social media traffic is not converting</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website loads slowly because of large images/videos</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No SEO targeting local fitness searches</li>
                </div>
              </ul>
            </div>
          </div>

          <div className={styles.buttonContainer}>
              <Link href="/#contact" className="buttonLink">Request a free consultation</Link>
              <Link href="/#pricing" className="buttonLink">See pricing</Link>
              <Link href="/portfolio" className="buttonLink">View Portfolio</Link>
          </div>
      </section>
    </main>
  );
}