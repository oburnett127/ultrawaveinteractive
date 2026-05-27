"use client";

import Link from "next/link";
import styles from "./StickyCTA.module.css";

export default function StickyCTA() {
  return (
    <div className={styles.stickyBar}>
      <Link href="/#contact" className={styles.primaryButton}>
        Free Consultation
      </Link>
      
      <a href="tel:+14055198318" className={styles.callButton}>
        Call Us
      </a>
    </div>
  );
}