"use client";

import styles from './LawFirmsLanding.module.css';

export default function LawFirmsLanding() {

  return (
    <main id="main-content">
      <section>
        <ul className={styles.unorderedList}>
          <li><strong>Law Firm Pain Points:</strong></li>
          <li className={styles.ulItem}><strong>Poor Mobile Experience</strong></li>
          <li>Many law firm websites are difficult to use on phones, causing potential clients to leave quickly.</li>
          <li className={styles.ulItem}><strong>Slow Website Speed</strong></li>
          <li>Slow-loading pages can reduce trust and hurt Google rankings.</li>
          <li className={styles.ulItem}><strong>Outdated Design</strong></li>
          <li>An outdated website can make a law firm appear less established or less trustworthy.</li>
          <li className={styles.ulItem}><strong>Lack of Clear Calls-to-Action</strong></li>
          <li>Visitors often cannot quickly find how to contact the firm or request a consultation.</li>              
          <li className={styles.ulItem}><strong>Weak Local SEO</strong></li>
          <li>Many firms are difficult to find in Google searches for local legal services.</li>              
          <li className={styles.ulItem}><strong>Generic Template Websites</strong></li>
          <li>Cookie-cutter websites often fail to communicate what makes a law firm different.</li>              
          <li className={styles.ulItem}><strong>Difficult Maintenance</strong></li>
          <li>Some websites become difficult or expensive to update over time.</li>              
        </ul>
      </section>
    </main>
  );
}