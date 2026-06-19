import Image from 'next/image';
import styles from './BusinessCard.module.css';

function BusinessCard({ src, alt, text }) {
  return (
    <div className={styles.card}>
      <Image 
        src={src} 
        alt={alt} 
        loading="lazy" 
        width={250} 
        height={150} 
        className={styles.cardImage}
        sizes="(max-width: 768px) 90vw, 250px"
       />
      <p className="centered-text">{text}</p>
    </div>
  );
}

export default BusinessCard;