
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import styles from "./Portfolio.module.css";

const screenshots = [
  {
    src: "/images/nsdologin.webp",
    alt: "NSDO Asset Management and Inventory login screen.",
    width: 417,
    height: 779,
    group: "mobile",
  },
  {
    src: "/images/nsdoeditprofilescreen.webp",
    alt: "NSDO AMI edit user profile screen.",
    width: 437,
    height: 766,
    group: "mobile",
  },
  {
    src: "/images/nsdosidebarmenuopen.webp",
    alt: "NSDO AMI sidebar menu opened.",
    width: 258,
    height: 360,
    group: "mobile",
  },
  {
    src: "/images/nsdoallusersdashboard.webp",
    alt: "NSDO AMI all users management dashboard.",
    width: 1660,
    height: 635,
    group: "desktop",
  },
  {
    src: "/images/nsdoadmindashboard.webp",
    alt: "NSDO AMI admin dashboard.",
    width: 1911,
    height: 870,
    group: "desktop",
  },
  {
    src: "/images/nsdouseractivitylogs.webp",
    alt: "NSDO AMI user activity log screen.",
    width: 1639,
    height: 853,
    group: "desktop",
  },
  {
    src: "/images/nsdouserdatacsv.webp",
    alt: "CSV file showing NSDO AMI user data.",
    width: 1721,
    height: 383,
    group: "desktop",
  },
];

const features = [
  {
    title: "Administrative dashboard",
    description:
      "Quick access to the application's functionality.",
  },
  {
    title: "User account management",
    description:
      "Add, edit, activate, deactivate, unlock, and delete user accounts.",
  },
  {
    title: "User activity logs",
    description:
      "View actions performed by users and actions performed on their accounts.",
  },
  {
    title: "CSV import and export",
    description:
      "Upload and download user account data.",
  },
];

export default function Portfolio() {
  const [activeImage, setActiveImage] = useState(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (activeImage === null) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setActiveImage(null);
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [activeImage]);

  const openImage = (index) => {
    setZoom(1);
    setActiveImage(index);
  };

  const closeImage = () => {
    setActiveImage(null);
    setZoom(1);
  };

  const renderScreenshot = (image, index) => (
    <button
      key={image.src}
      type="button"
      className={styles.screenshotButton}
      onClick={() => openImage(index)}
      aria-label={`Enlarge: ${image.alt}`}
    >
      <Image
        src={image.src}
        alt={image.alt}
        width={image.width}
        height={image.height}
        className={styles.screenshot}
        sizes={
          image.group === "mobile"
            ? "(max-width: 768px) 75vw, 300px"
            : "(max-width: 768px) 94vw, 50vw"
        }
      />
      <span className={styles.enlargeHint}>
        Tap or click to enlarge
      </span>
    </button>
  );

  return (
    <main id="main-content" className={styles.portfolioPage}>
      <nav
        className={styles.buttonContainer}
        aria-label="Portfolio navigation"
      >
        <Link href="/#contact" className="buttonLink">
          Email us / Request a free consultation
        </Link>
        <Link href="/#pricing" className="buttonLink">
          See pricing
        </Link>
      </nav>

      <header className={styles.pageHeader}>
        <h1>Portfolio</h1>
        <h2>Web Apps</h2>
      </header>

      <section
        className={styles.contentSection}
        aria-labelledby="project-title"
      >
        <div className={styles.projectDetails}>
          <h3 id="project-title" className={styles.projectTitle}>
            1. Asset Management and Inventory System
          </h3>

          <p className={styles.organizationName}>
            New Way Social Development Organization
            (non-profit)
          </p>

          <ul className={styles.featureList}>
            {features.map((feature) => (
              <li key={feature.title} className={styles.featureItem}>
                <strong>{feature.title}</strong>
                <p>{feature.description}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.mobileScreenshots}>
          {screenshots
            .map((image, index) => ({ image, index }))
            .filter(({ image }) => image.group === "mobile")
            .map(({ image, index }) =>
              renderScreenshot(image, index)
            )}
        </div>

        <div className={styles.desktopScreenshots}>
          {screenshots
            .map((image, index) => ({ image, index }))
            .filter(({ image }) => image.group === "desktop")
            .map(({ image, index }) =>
              renderScreenshot(image, index)
            )}
        </div>
      </section>

      {activeImage !== null && (
        <div
          className={styles.lightbox}
          role="dialog"
          aria-modal="true"
          aria-label="Enlarged portfolio screenshot"
        >
          <div className={styles.lightboxToolbar}>
            <button
              type="button"
              onClick={() =>
                setZoom((value) => Math.max(1, value - 0.5))
              }
              disabled={zoom <= 1}
            >
              −
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() =>
                setZoom((value) => Math.min(4, value + 0.5))
              }
              disabled={zoom >= 4}
            >
              +
            </button>
            <button type="button" onClick={closeImage}>
              Close
            </button>
          </div>

          <div className={styles.lightboxContent}>
            <Image
              src={screenshots[activeImage].src}
              alt={screenshots[activeImage].alt}
              width={screenshots[activeImage].width}
              height={screenshots[activeImage].height}
              className={styles.enlargedImage}
              style={{
                width: `${zoom * 100}%`,
              }}
              sizes="100vw"
              priority
            />
          </div>
        </div>
      )}
    </main>
  );
}
