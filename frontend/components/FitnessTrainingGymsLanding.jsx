"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function OnlineCoachingLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Fitness Training and Gym Websites Built for Client Conversion</h1>
      <h2>Mobile-friendly, professionally designed fitness training and gym websites focused on credibility, visibility, and helping potential clients contact your business.</h2>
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
              <h2 className={styles.leftAlignedHeading}>Fitness Training and Gym Pain Points:</h2>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <li className={styles.spaceBelow}>Low membership signups from the website</li>
                <li className={styles.spaceBelow}>Website does not reflect gym atmosphere or energy</li>
                <li className={styles.spaceBelow}>Hard to display class schedules</li>
                <li className={styles.spaceBelow}>Poor mobile experience for users on phones</li>
                <li className={styles.spaceBelow}>No online booking or membership signup</li>
                <li className={styles.spaceBelow}>Competitors rank higher on Google</li>
                <li className={styles.spaceBelow}>Difficulty showcasing transformations/testimonials</li>
                <li className={styles.spaceBelow}>Visitors cannot quickly find pricing information</li>
                <li className={styles.spaceBelow}>Social media traffic is not converting</li>
                <li className={styles.spaceBelow}>Website loads slowly because of large images/videos</li>
                <li className={styles.spaceBelow}>No SEO targeting local fitness searches</li>
              </ul>
            </div>

          <div className={styles.textBelow}>
            <h2>Websites for Many Types of Fitness Training/Gym Businesses</h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft} ${styles.spaceBelow}`}>
              <li className={styles.ulItem}>Commercial Gyms</li>
              <li className={styles.ulItem}>Boutique Fitness Studios</li>
              <li className={styles.ulItem}>Personal Training Studios</li>
              <li className={styles.ulItem}>Independent Personal Trainers</li>
              <li className={styles.ulItem}>CrossFit Gyms</li>
              <li className={styles.ulItem}>Functional Fitness Centers</li>
              <li className={styles.ulItem}>Strength & Conditioning Gyms</li>
              <li className={styles.ulItem}>Powerlifting Gyms</li>
              <li className={styles.ulItem}>Bodybuilding Gyms</li>
              <li className={styles.ulItem}>Women&apos;s Fitness Centers</li>
              <li className={styles.ulItem}>Men&apos;s Fitness Centers</li>
              <li className={styles.ulItem}>24-Hour Fitness Gyms</li>
              <li className={styles.ulItem}>Boot Camp Fitness Programs</li>
              <li className={styles.ulItem}>HIIT (High-Intensity Interval Training) Studios</li>
              <li className={styles.ulItem}>Yoga Studios</li>
              <li className={styles.ulItem}>Pilates Studios</li>
              <li className={styles.ulItem}>Indoor Cycling (Spin) Studios</li>
              <li className={styles.ulItem}>Martial Arts Schools</li>
              <li className={styles.ulItem}>Boxing Gyms</li>
              <li className={styles.ulItem}>Kickboxing Studios</li>
              <li className={styles.ulItem}>MMA Gyms</li>
              <li className={styles.ulItem}>Dance Fitness Studios</li>
              <li className={styles.ulItem}>Zumba Studios</li>
              <li className={styles.ulItem}>Senior Fitness Centers</li>
              <li className={styles.ulItem}>Sports Performance Training Centers</li>
              <li className={styles.ulItem}>Athletic Training Facilities</li>
              <li className={styles.ulItem}>Physical Fitness Assessment Centers</li>
              <li className={styles.ulItem}>Wellness & Fitness Centers</li>
              <li className={styles.ulItem}>Corporate Fitness Providers</li>
              <li className={styles.ulItem}>Outdoor Fitness Boot Camps</li>
              <li className={styles.ulItem}>Online Fitness Coaches</li>
              <li className={styles.ulItem}>Virtual Personal Trainers</li>
              <li className={styles.ulItem}>Nutrition Coaching Businesses</li>
              <li className={styles.ulItem}>Weight Loss Coaching Centers</li>
              <li className={styles.ulItem}>Rehabilitation & Corrective Exercise Studios</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}