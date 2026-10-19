"use client";

import Link from 'next/link';
import styles from './Portfolio.module.css';
import Image from 'next/image';

export default function Portfolio() {

  return (
    <main id="main-content">
      <h1>Portfolio</h1>
      <h2>Web Apps</h2>
      
      <section className={styles.contentSection}>
        <div className={styles.container}>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/nsdologin.webp"
              alt="NSDO Asset Management and Inventory login screen."
              width={417}
              height={779}
              className={styles.leftImage}
            />
          </div>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/nsdoeditprofilescreen.webp"
              alt="NSDO AMI edit user profile screen."
              width={437}
              height={766}
              className={styles.leftImage}
              sizes="(max-width: 768px) 90vw, 437px"
            />
          </div>
          <div className={styles.leftImageContainer}>
            <Image
              src="/images/nsdosidebarmenuopen.webp"
              alt="NSDO AMI sidebar menu opened."
              width={258}
              height={360}
              className={styles.leftImage}
              sizes="(max-width: 768px) 90vw, 258px"
            />
          </div>
        </div>
        
        <div className={styles.container}>
          <div className={styles.textOnRight}>
              <div className={styles.leftAlignedHeading}><strong>1. Asset Management and Inventory System</strong></div>
                <p className={styles.leftAlignedHeading}>New Way Social Development Organization (non-profit)</p>
              <ul className={`${styles.unorderedList} ${styles.spaceOnLeft}`}>  
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Needed dashboard for quickly accessing various functionality.</strong></li>
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Needed user management screen for performing admin tasks.</strong></li>
                  <li>Needed to be able to edit, deactivate, activate, unlock, delete and add user accounts.</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Needed activity logs for user accounts.</strong></li>
                  <li>Activity logs which allowed admins to see what actions a user had taken and which actions were taken on a user.</li>
                </div>
                <div className={styles.spaceBelow}>
                  <li className={styles.ulItem}><strong>Needed download/upload CSV for user account data.</strong></li>              
                </div>
              </ul>
          </div>
          <div className={styles.rightImageContainer}>
            <Image
              src="/images/nsdoallusersdashboard.webp"
              alt="NSDO AMI all users management dashboard."
              width={1660}
              height={635}
              className={styles.leftImage}
              sizes="(max-width: 768px) 90vw, 1660px"
            />
          </div>
          <div className={styles.rightImageContainer}>
            <Image
              src="/images/nsdoadmindashboard.webp"
              alt="NSDO AMI admin dashboard."
              width={1911}
              height={870}
              className={styles.leftImage}
              sizes="(max-width: 768px) 90vw, 1911px"
            />
          </div>
          <div className={styles.rightImageContainer}>
            <Image
              src="/images/nsdouseractivitylogs.webp"
              alt="NSDO AMI user activity log screen. Shows actions performed on a user and actions performed by a user."
              width={1639}
              height={853}
              className={styles.leftImage}
              sizes="(max-width: 768px) 90vw, 1639px"
            />
          </div>
          <div className={styles.rightImageContainer}>
            <Image
              src="/images/nsdouserdatacsv.webp"
              alt="CSV file showing NSDO AMI user data."
              width={1721}
              height={383}
              className={styles.leftImage}
              sizes="(max-width: 768px) 90vw, 1721px"
            />
          </div>
        </div>

        <div className={styles.buttonContainer}>
          <Link href="/#contact" className="buttonLink">Email us / Request a free consultation</Link>
          <Link href="/#pricing" className="buttonLink">See pricing</Link>
          <Link href="/portfolio" className="buttonLink">View Portfolio</Link>
        </div>
      </section>
    </main>
  );
}