"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function CateringLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Catering Websites Built for Client Conversion</h1>
      <p className={`${styles.subheading} ${styles.textCentered}`}>Mobile-friendly, professionally designed catering websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
      <section className={styles.contentSection}>
        <div className={styles.container}>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/catering.webp"
              alt="Catered food on a table."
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
            <h2 className={styles.leftAlignedHeading}>Catering Pain Points:</h2>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <li className={styles.spaceBelow}>Hard to display menus clearly</li>
                <li className={styles.spaceBelow}>Website does not reflect food quality or professionalism</li>
                <li className={styles.spaceBelow}>Difficulty managing inquiries for events</li>
                <li className={styles.spaceBelow}>No online quote/request system</li>
                <li className={styles.spaceBelow}>Poor photo presentation</li>
                <li className={styles.spaceBelow}>Weak SEO for local catering searches</li>
                <li className={styles.spaceBelow}>Visitors leave without contacting the business</li>
                <li className={styles.spaceBelow}>Website not optimized for mobile users</li>
                <li className={styles.spaceBelow}>Hard to showcase testimonials and past events</li>
                <li className={styles.spaceBelow}>Branding feels inconsistent or outdated</li>
              </ul>
          </div>

          <div className={styles.textBelow}>
            <h2>Websites for Many Types of Catering</h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft} ${styles.spaceBelow}`}>
              <li className={styles.ulItem}>Wedding Caterers</li>
              <li className={styles.ulItem}>Corporate Catering Companies</li>
              <li className={styles.ulItem}>Private Event Caterers</li>
              <li className={styles.ulItem}>BBQ Catering Services</li>
              <li className={styles.ulItem}>Food Truck Catering</li>
              <li className={styles.ulItem}>Luxury Catering Companies</li>
              <li className={styles.ulItem}>Buffet Catering Services</li>
              <li className={styles.ulItem}>Banquet Caterers</li>
              <li className={styles.ulItem}>Holiday Event Caterers</li>
              <li className={styles.ulItem}>Meal Prep Catering Services</li>
              <li className={styles.ulItem}>Birthday Party Caterers</li>
              <li className={styles.ulItem}>Festival & Event Food Vendors</li>
              <li className={styles.ulItem}>Mobile Catering Businesses</li>
              <li className={styles.ulItem}>Catering Companies for Schools & Universities</li>
              <li className={styles.ulItem}>Nonprofit Event Caterers</li>
              <li className={styles.ulItem}>Sports Event Catering Companies</li>
              <li className={styles.ulItem}>Farm-to-Table Catering Services</li>
              <li className={styles.ulItem}>Dessert Catering Businesses</li>
              <li className={styles.ulItem}>Vegan & Specialty Diet Caterers</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}