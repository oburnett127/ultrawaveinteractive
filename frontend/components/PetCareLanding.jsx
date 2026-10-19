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
            <h2 className={styles.leftAlignedHeading}>Pet Care Pain Points:</h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
              <li className={styles.spaceBelow}>Hard to build trust with pet owners</li>
              <li className={styles.spaceBelow}>Website looks outdated or unprofessional</li>
              <li className={styles.spaceBelow}>No easy appointment scheduling</li>
              <li className={styles.spaceBelow}>Difficulty showing services clearly</li>
              <li className={styles.spaceBelow}>Missing customer reviews and testimonials</li>
              <li className={styles.spaceBelow}>Poor local SEO visibility</li>
              <li className={styles.spaceBelow}>Website does not work well on mobile</li>
              <li className={styles.spaceBelow}>Customers cannot quickly find pricing or hours</li>
              <li className={styles.spaceBelow}>Hard to showcase facility photos</li>
              <li className={styles.spaceBelow}>Losing bookings to competitors with better websites</li>
            </ul>
          </div>

          <div className={styles.textBelow}>
            <h2>Websites for Many Types of Pet Care Businesses</h2>
            <ul className={`${styles.unorderedList} ${styles.spaceOnLeft} ${styles.spaceBelow}`}>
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
        </div>
      </section>
    </main>
  );
}