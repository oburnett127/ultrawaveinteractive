"use client";

import { useState } from "react";
import styles from "./FAQ.module.css";

const faqItems = [
  {
    question: "Will my website show up on Google?",
    answer:
      "Your website will be built using basic SEO practices such as mobile responsiveness, fast loading pages, clean page structure, and proper indexing setup. While no one can guarantee top rankings on Google, these foundational SEO practices help improve visibility in search results.",
  },
  {
    question: "Can I update the site myself?",
    answer:
      "Yes. Depending on the project, editable features such as blog posts, text content, images, or product listings can be built into the website.",
  },
  {
    question: "How long does a website take to build?",
    answer:
      "Smaller business websites might be completed within 1–3 weeks, while larger custom projects may take longer depending on the features required.",
  },
  {
    question: "Do you redesign existing websites?",
    answer:
      "Yes. Existing websites must be redesigned completely to improve speed, appearance, mobile responsiveness, and overall user experience. We will have to change your hosting provider and redesign your website. If you have a Wordpress website hosted on a website-builder platform we will have to redesign a custom-coded solution hosted on a reliable custom-coded hosting provider.",
  },
  {
    question: "Why don't you make Wordpress or Wix websites?",
    answer:
      "Websites made using a website-builder platform often end up costing you more money in the long run than making a custom-coded website. They are also less secure than custom-coded websites. You are limited in terms of what the plugins will allow you to do with a website-builder plaform, but with a custom-coded website you are not as limited. Custom-coded websites often run much faster than a website built using a website-builder platform.",
  },
  {
    question: "Do you provide hosting?",
    answer:
      "We can help you get setup with a hosting provider (Northflank), we can get your website hosting setup for you, and we can help setup Cloudflare for you, but we do not provide in-house hosting services.",
  },
  {
    question: "Do you charge a monthly fee? Do you provide maintenance services?",
    answer:
      "We do not charge a monthly fee. We charge a flat fee for the initial design of your website. We do not charge by the hour. In the future if you need changes we may charge another flat fee. We provide maintenance services but may charge a flat fee for each maintenance request.",
  },
  {
    question: "Can clients contact us directly through the website?",
    answer:
      "Yes, we make it easy for clients to contact you directly through the website we design for you.",
  },
  {
    question: "Will the website work on mobile devices?",
    answer:
      "Yes, we design each website so that it works well and looks outstanding on mobile devices as well as desktop computers.",
  },
  {
    question: "Do you provide SEO services?",
    answer:
      "Your website will be built using basic SEO practices such as mobile responsiveness, fast loading pages, clean page structure, and proper indexing setup. While no one can guarantee top rankings on Google, these foundational SEO practices help improve visibility in search results.",
  },
  {
    question: "What happens if my website goes down?",
    answer:
      "Give me a call anytime. I will work to get your website running again quickly.",
  },
  {
    question: "Can you build booking and scheduling systems? Can you integrate payment systems? Can you build e-commerce websites, customer portals and dashboards?",
    answer:
      "Yes I can do all of those things. Just give me a call.",
  },
  {
    question: "Do you use HTTPS and SSL certificates?",
    answer:
      "Yes I use both in every project I work on.",
  },
  {
    question: "What happens if my website gets hacked?",
    answer:
      "While no website can be guaranteed 100% immune from attacks, security best practices are implemented to help reduce risk, including HTTPS, secure hosting practices, Cloudflare protection, spam prevention, and secure development techniques. If a security issue occurs, call me right away. The problem can be investigated and steps can be taken to restore and secure the website.",
  },   
  {
    question: "What types of clients do you work with?",
    answer:
      "I work with many types of clients and many types of businesses in the United States only.",
  },
  {
    question: "What payment methods do I accept?",
    answer:
      "I accept credit and debit card payments using Square. I also accept checks. Pay to the order of: Ultrawave Interactive LLC.",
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