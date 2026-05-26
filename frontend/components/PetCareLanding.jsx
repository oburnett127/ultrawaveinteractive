"use client";

import Link from 'next/link';
import Image from 'next/image';
import styles from '@/components/ServicesLanding.module.css';

export default function PetCareLanding() {

  return (
    <main id="main-content">
      <h1>Fast, Professional Pet Care Websites Built for Client Conversion</h1>
      <p className={styles.subheading}>Mobile-friendly, professionally designed pet care websites focused on credibility, visibility, and helping potential clients contact your business.</p>
      
      <section className={styles.contentSection}>
        <div className={styles.container}>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/petcare.webp"
              alt="Dog having fur groomed."
              width={1000}
              height={654}
              className={styles.leftImage}
            />
          </div>

          <p className={`${styles.subheading} ${styles.textBelow}`}>Websites for Many Types of Law Firms</p>
          <ul className={`${styles.unorderedList} ${styles.textBelow}`}>
            <li className={styles.ulItem}></li>
            <li className={styles.ulItem}>Pet Grooming Businesses</li>
            <li className={styles.ulItem}>Dog Boarding Facilities</li>
            <li className={styles.ulItem}>Pet Sitting Services</li>
            <li className={styles.ulItem}>Dog Walking Businesses</li>
            <li className={styles.ulItem}>Veterinary Clinics</li>
            <li className={styles.ulItem}>Mobile Grooming Services</li>
            <li className={styles.ulItem}>Pet Daycare Centers</li>
            <li className={styles.ulItem}>Dog Training Businesses</li>
            <li className={styles.ulItem}>Pet Supply Stores</li>
            <li className={styles.ulItem}>Pet Photography Businesses</li>
            <li className={styles.ulItem}>Animal Rescue Organizations</li>
            <li className={styles.ulItem}>Exotic Pet Care Services</li>
            <li className={styles.ulItem}>Pet Transportation Services</li>
            <li className={styles.ulItem}>Pet Spa Businesses</li>
            <li className={styles.ulItem}>Aquarium Maintenance Services</li>
            <li className={styles.ulItem}>Horse Boarding Facilities</li>
            <li className={styles.ulItem}>Pet Waste Removal Services</li>
            <li className={styles.ulItem}>Holistic Pet Care Providers</li>
            <li className={styles.ulItem}>Emergency Veterinary Clinics</li>
            <li className={styles.ulItem}>Pet Adoption Agencies</li>
          </ul>       
        </div>
        <div className={styles.container}>
          <div className={styles.textOnRight}>
              <div className={styles.leftAlignedHeading}><strong>Pet Care Pain Points:</strong></div>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li>Hard to build trust with pet owners</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website looks outdated or unprofessional</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>No easy appointment scheduling</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Difficulty showing services clearly</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Missing customer reviews and testimonials</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Poor local SEO visibility</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Website does not work well on mobile</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Customers cannot quickly find pricing or hours</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Hard to showcase facility photos</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li>Losing bookings to competitors with better websites</li>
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