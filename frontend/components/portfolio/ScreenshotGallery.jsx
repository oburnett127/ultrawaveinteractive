"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import styles from "../Portfolio.module.css";

export default function ScreenshotGallery({ screenshots }) {
  const [activeImage, setActiveImage] = useState(null);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    if (!activeImage) return;
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    closeRef.current.focus();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [activeImage]);

  return (
    <>
      <div className={styles.gallery}>
        {screenshots.map((image, index) => (
          <figure key={image.src} className={index === 0 ? styles.heroFigure : image.group === "mobile" ? styles.mobileFigure : styles.desktopFigure}>
            <button type="button" className={styles.screenshotButton} onClick={() => setActiveImage(image)} aria-label={`Enlarge: ${image.alt}`} aria-haspopup="dialog">
              <Image src={image.src} alt={image.alt} width={image.width} height={image.height} className={styles.screenshot} sizes={image.group === "mobile" ? "(max-width: 640px) 85vw, 320px" : index === 0 ? "(max-width: 1440px) 94vw, 1360px" : "(max-width: 640px) 94vw, 46vw"} />
            </button>
            <figcaption>{image.caption || image.alt} <span>· Click to enlarge</span></figcaption>
          </figure>
        ))}
      </div>
      <dialog ref={dialogRef} className={styles.viewer} aria-label="Enlarged portfolio screenshot" onCancel={() => setActiveImage(null)} onClick={(event) => { if (event.target === event.currentTarget) setActiveImage(null); }} onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); setActiveImage(null); }
        // The close button is the viewer's only focusable control.
        if (event.key === "Tab") { event.preventDefault(); closeRef.current.focus(); }
      }}>
        {activeImage && <div className={styles.viewerContent}>
          <button ref={closeRef} type="button" className={styles.closeButton} onClick={() => setActiveImage(null)}>Close <span aria-hidden="true">×</span></button>
          <Image src={activeImage.src} alt={activeImage.alt} width={activeImage.width} height={activeImage.height} className={styles.enlargedImage} sizes="96vw" />
          <p>{activeImage.caption || activeImage.alt}</p>
        </div>}
      </dialog>
    </>
  );
}
