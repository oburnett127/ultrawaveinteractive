"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function CateringLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Catering Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed catering websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
      <section className={styles.contentSection}>
        <div className={styles.container}>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/catering.webp"
              alt="Catered food on a table."
              width={1000}
              height={654}
              className={styles.leftImage}
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Catering</p>
          <ul className={`${styles.unorderedList} ${styles.textBelow}`}>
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

        <div className={styles.container}>
          <div className={styles.textOnRight}>
              <div className={styles.leftAlignedHeading}><strong>Catering Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Hard to display menus clearly</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website does not reflect food quality or professionalism</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficulty managing inquiries for events</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No online quote/request system</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor photo presentation</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Weak SEO for local catering searches</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Visitors leave without contacting the business</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website not optimized for mobile users</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to showcase testimonials and past events</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Branding feels inconsistent or outdated</li>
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