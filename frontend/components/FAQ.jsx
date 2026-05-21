"use client";

import { useState } from "react";
import styles from "./FAQ.module.css";

const faqItems = [
  {
    question: "Will my website show up on Google?",
    answer:
      "Your website will be built using SEO-friendly practices such as mobile responsiveness, fast loading pages, clean page structure, and proper indexing setup. While no one can guarantee top rankings on Google, these foundational SEO practices help improve visibility in search results.",
  },
  {
    question: "Can I update the site myself?",
    answer:
      "Yes. Depending on the project, editable features such as blog posts, text content, images, or product listings can be built into the website. Ongoing maintenance and update services are also available.",
  },
  {
    question: "How long does a website take to build?",
    answer:
      "Smaller business websites are typically completed within 1–3 weeks, while larger custom projects may take longer depending on the features required.",
  },
  {
    question: "Do you redesign existing websites?",
    answer:
      "Yes. Existing websites can be redesigned to improve speed, appearance, mobile responsiveness, and overall user experience.",
  },
];

export default function FAQ() {
  const [openIndex, setOpenIndex] = useState(null);

  function toggleFAQ(index) {
    if (openIndex === index) {
      setOpenIndex(null);
    } else {
      setOpenIndex(index);
    }
  }

  return (
    <section className={styles.faqSection}>
      <div className={styles.faqContent}>
        <h2 className={styles.heading}>Frequently Asked Questions</h2>

        <div className={styles.faqContainer}>
          {faqItems.map((item, index) => (
            <div key={index} className={styles.faqItem}>
              <button
                className={styles.questionButton}
                onClick={() => toggleFAQ(index)}
              >
                <span>{item.question}</span>

                <span className={styles.symbol}>
                  {openIndex === index ? "−" : "+"}
                </span>
              </button>

              <div
                className={`${styles.answerWrapper} ${
                  openIndex === index ? styles.open : ""
                }`}
              >
                <p className={styles.answer}>{item.answer}</p>
              </div>
            </div>
        ))}
        </div>
      </div>
    </section>
  );
}