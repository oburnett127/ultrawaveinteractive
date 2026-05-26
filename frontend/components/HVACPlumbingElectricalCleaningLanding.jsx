"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function HVACPlumbingElectricalCleaningHomeServicesLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional HVAC/Plumbing/Electrical/Cleaning Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed HVAC/plumbing/electrical/cleaning websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
      <section className={styles.contentSection}>
        <div className={styles.container}>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/hvacmenu.webp"
              alt="Technician touches HVAC menu."
              width={1000}
              height={654}
              className={styles.leftImage}
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Service Companies</p>
          <ul className={`${styles.unorderedList} ${styles.textBelow}`}>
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
        <div className={styles.container}>
          <div className={styles.textOnRight}>
              <div className={styles.leftAlignedHeading}><strong>HVAC/Plumbing/Electrical/Cleaning Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Not appearing in local Google searches</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Losing leads to competitors with better websites</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Customers cannot quickly request service</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor mobile experience</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Slow-loading website</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No emergency service call CTA</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to showcase reviews and trustworthiness</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website looks outdated</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No clear service area information</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Weak SEO for local searches</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficult for customers to contact the business quickly</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website not generating enough phone calls</li>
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