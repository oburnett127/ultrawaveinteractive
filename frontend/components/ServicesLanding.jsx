"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function ServicesLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Service Business Websites Built for Client Conversion</h1>
      <p className={`${styles.subheading} ${styles.textCentered}`}>Mobile-friendly, professionally designed service business websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      <section className={styles.contentSection}>
        <div className={styles.container}>
            <div className={styles.leftImageContainer}>
              <Image
                src="/images/hvacmenu.webp"
                alt="Technician touches HVAC menu."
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
            <h2 className={styles.leftAlignedHeading}><strong>Service Businesses Pain Points:</strong></h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
              <li className={styles.spaceBelow}>Not appearing in local Google searches</li>
              <li className={styles.spaceBelow}>Losing leads to competitors with better websites</li>
              <li className={styles.spaceBelow}>Customers cannot quickly request service</li>
              <li className={styles.spaceBelow}>Poor mobile experience</li>
              <li className={styles.spaceBelow}>Slow-loading website</li>
              <li className={styles.spaceBelow}>No emergency service call CTA</li>
              <li className={styles.spaceBelow}>Hard to showcase reviews and trustworthiness</li>
              <li className={styles.spaceBelow}>Website looks outdated</li>
              <li className={styles.spaceBelow}>No clear service area information</li>
              <li className={styles.spaceBelow}>Weak SEO for local searches</li>
              <li className={styles.spaceBelow}>Difficult for customers to contact the business quickly</li>
              <li className={styles.spaceBelow}>Website not generating enough phone calls</li>
            </ul>
          </div>

          <div className={styles.textBelow}>
            <h2>Websites for Many Types of Service Businesses</h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft} ${styles.spaceBelow}`}>
              <li className={styles.ulItem}>HVAC Companies</li>
              <li className={styles.ulItem}>Plumbing Companies</li>
              <li className={styles.ulItem}>Electrical Contractors</li>
              <li className={styles.ulItem}>Residential Cleaning Services</li>
              <li className={styles.ulItem}>Commercial Cleaning Companies</li>
              <li className={styles.ulItem}>Carpet Cleaning Services</li>
              <li className={styles.ulItem}>Window Cleaning Businesses</li>
              <li className={styles.ulItem}>Pressure Washing Compnies</li>
              <li className={styles.ulItem}>Applicance Repair Services</li>
              <li className={styles.ulItem}>Roofing Contractors</li>
              <li className={styles.ulItem}>Pest Control Companies</li>
              <li className={styles.ulItem}>Handyman Services</li>
              <li className={styles.ulItem}>Painting Contractors</li>
              <li className={styles.ulItem}>Home Remodeling Compnies</li>
              <li className={styles.ulItem}>Junk Removal Services</li>
              <li className={styles.ulItem}>Garage Door Repair Companies</li>
              <li className={styles.ulItem}>Water Damage Restoration Services</li>
              <li className={styles.ulItem}>Locksmith Businesses</li>
              <li className={styles.ulItem}>Chimney Cleaning Services</li>
              <li className={styles.ulItem}>Concrete Contractors</li>
              <li className={styles.ulItem}>Fence Installation Companies</li>
              <li className={styles.ulItem}>Tree Removal Services</li>
              <li className={styles.ulItem}>Solar Installation Companies</li>
              <li className={styles.ulItem}>Security System Installers</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}