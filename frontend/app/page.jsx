import FAQ from '@/components/FAQ.jsx';
import ContactForm from "@/components/ContactForm.jsx";
import Link from "next/link";
import BusinessCard from "@/components/BusinessCard.jsx";
import Image from "next/image";
import CustomDevelopmentTable from "@/components/CustomDevelopmentTable.jsx";
import PricingComparisonTable from "@/components/PricingComparisonTable.jsx";
import styles from '@/styles/home.module.css';
import "@/styles/globals.css";

/* ----------------------------------
   SEO (App Router way)
---------------------------------- */
export const metadata = {
  title: "Ultrawave Interactive | Custom Websites, Software & Mobile Apps",
  description:
    "Custom website design, web application development, mobile app development, payment integrations, accessibility, and SEO services for businesses in the United States.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com",
    siteName: "Ultrawave Interactive",
    images: [
      {
        url: "/images/revchart.webp",
        width: 500,
        height: 250,
      },
    ],
    type: "website",
  },
};

/* ----------------------------------
   Server-side data fetch
---------------------------------- */
async function getPosts() {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SITE_URL}/api/list`, {
      cache: "force-cache"
    });
    
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.posts) ? data.posts : [];
  } catch (err) {
    //logger.error("❌ Failed to load posts:", err);
    return [];
  }
}

export default async function Home() {
  const posts = await getPosts();

  const items = [
    "Law Firms",
    "Marketing",
    "Online Coaching",
    "Landscaping",
    "Catering",
    "Pet Care",
    "Dental Care",
    "Gyms",
    "Fitness Training",
    "Plumbing",
    "Cleaning",
    "HVAC",
    "Electrical"
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    "name": "Ultrawave Interactive Web Design",
    "image": "/images/revchart.webp",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "5620 NW 103rd Street",
      "addressLocality": "Oklahoma City",
      "addressRegion": "OK",
      "addressCountry": "USA"
    },
    "description":
      "Providing customized websites and technology solutions across the United States. Dedicated to quality and client satisfaction.",
    "telephone": "+14055198318",
    "areaServed": "United States",
    "url": "https://ultrawaveinteractive.com",
    "openingHours": "Su-Sa 10:00-18:00"
  };

  return (
    <>
      {/* JSON-LD */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <main id="main-content">
        <section className={styles.heroSection}>
          <h2>Web design/development and software/mobile app development for businesses all over the United States.</h2>
          <div className={styles.heroRow}>

            {/* LEFT COLUMN */}
            <div className="heroColumn leftColumn">

              <div className={styles.leftImageContainer}>
                <Image
                  src="/images/handholdingmenu.webp"
                  alt="Hand holding a digital menu."
                  width={1000}
                  height={618}
                  className={styles.leftImage}
                  sizes="(max-width: 768px) 100vw, 1000px"
                />
              </div>

              <div className={styles.leftColumn}>
                <h3>Quality Work</h3>
                <hr />
                <div className={styles.businessLinks}>
                  <p className={styles.listStartText}>Websites/software/mobile apps for...</p>
                  <Link href="/services/lawfirms">
                    Law Firms
                  </Link>
                  <Link href="/services/marketing">
                    Marketing
                  </Link>
                  <Link href="/services/onlinecoaching">
                    Online Coaching
                  </Link>
                  <Link href="/services/fitnesstraininggyms">
                    Fitness Training/Gyms
                  </Link>
                  <Link href="/services/petcare">
                    Pet Care
                  </Link>
                  <Link href="/services/dentalcare">
                    Dental Care
                  </Link>
                  <Link href="/services/landscaping">
                    Landscaping
                  </Link>
                  <Link href="/services/catering">
                    Catering
                  </Link>
                  <Link href="/services/hvacplumbingelectricalcleaning">
                    Service Businesses
                  </Link>
                </div>
              </div>
            </div>

            {/* CENTER COLUMN */}
            <div className={`${styles.heroColumn} ${styles.centerColumn}`}>

              <div className={`${styles.buttonContainer} ${styles.spaceBelow}`}>
                  <Link href="/#contact" className="buttonLink">Free consultation</Link>
                  <Link href="tel:+14055198318" className="buttonLink">Call Us</Link>
                  <Link href="/#pricing" className="buttonLink">See pricing</Link>
                  <Link href="/portfolio" className="buttonLink">View Portfolio</Link>
              </div>
              
              <h3>Timely Service</h3>

              <p className={styles.centeredHeroText}>
                I build software/mobile apps and replace slow builder platform websites with{" "}
                <strong>high-performance</strong> custom websites!
                I do not use website design templates!
              </p>

              <div className={styles.heroImageContainer}>
                <Image
                  src="/images/rocketclock.webp"
                  alt="Flying rocket clock."
                  priority
                  width={1200}
                  height={600}
                  className={styles.hero}
                  sizes="(max-width: 768px) 100vw, 1200px"
                />
              </div>

            </div>
            {/* RIGHT COLUMN */}
            <div className={`${styles.heroColumn} ${styles.rightColumn}`}>

              <div className={styles.rightImageContainer}>
                <Image
                  src="/images/revchart.webp"
                  alt="Revenue chart showing an increase in revenue."
                  width={500}
                  height={250}
                  className={styles.rightImage}
                  sizes="(max-width: 768px) 100vw, 500px"
                />

                <p className={styles.revenueText}>
                  Increased Revenue
                </p>
              </div>

              <section className={`${styles.blogSection} ${styles.sect}`}>
                <h2>Recent Blog Entries</h2>

                {posts.length === 0 ? (
                  <p>No posts found.</p>
                ) : (
                  <ul className={styles.blogList}>
                    {posts.map((post) => (
                      <li className={styles.ulItem} key={post.id}>
                        <Link className={styles.anchor} href={`/blog/${post.slug}`}>
                          {post.title || "Untitled Post"}
                        </Link>

                        <span className={styles.whiteText}>
                          (
                          {new Date(
                            post.createdAt
                          ).toLocaleDateString()}
                          )
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <Link href="/blog">
                Blog Page
              </Link>
            </div>
          </div>
        </section>

        <div id="pricing">
          <PricingComparisonTable />
        </div>

        <div className={styles.feeNoteText}>
          Advanced Applications/Mobile Apps Development starting at $8,000 (one time flat fee). Note that the prices given are not final prices. Each project is different and needs different pricing depending on the needs of your business.
        </div>
        
        <hr />

        <div className={`${styles.buttonContainer} ${styles.spaceBelow}`}>
          <Link href="/#contact" className="buttonLink">Free consultation</Link>
          <Link href="tel:+14055198318" className="buttonLink">Call Us</Link>
        </div>

        <section className={`${styles.moreInfoSection} ${styles.sect} ${styles.addTopMargin}`}>
          <div className={`${styles.moreInfoRow} ${styles.addTopMargin}`}>
            {/* LEFT COLUMN */}
            <div className={`${styles.moreInfoColumn} ${styles.spaceBelow} ${styles.addTopMargin}`}>
              <ul className={styles.unorderedList}>
                <li className={styles.ulItem}><strong>What I do:</strong></li>
                <li className={styles.ulItem}>Custom business websites</li>
                <li className={styles.ulItem}>Custom web app development</li>
                <li className={styles.ulItem}>Mobile app development</li>
                <li className={styles.ulItem}>SEO-focused page structure</li>
                <li className={styles.ulItem}>Mobile responsive layouts</li>
                <li className={styles.ulItem}>Website speed optimization</li>
                <li className={styles.ulItem}>Contact forms and lead generation</li>
                <li className={styles.ulItem}>Secure payment integration</li>
                <li className={styles.ulItem}>Booking systems</li>
                <li className={styles.ulItem}>Blog systems</li>
                <li className={styles.ulItem}>Ongoing maintenance</li>
                <li className={styles.ulItem}>Cloudflare protection and security hardening</li>
                <li className={styles.ulItem}>Reporting apps</li>
              </ul>
            </div>
            <div className={`${styles.moreInfoColumn} ${styles.spaceBelow} ${styles.addTopMargin}`}>
              <ul className={styles.unorderedList}>
                <li><strong>The Process - How it Works:</strong></li>
                <li>1. Discovery Call</li>
                <li>2. Design & Planning</li>
                <li>3. Development</li>
                <li>4. Testing</li>
                <li>5. Launch</li>
                <li>6. Support</li>
              </ul>
            </div>
            <div className={`${styles.moreInfoColumn} ${styles.spaceBelow} ${styles.addTopMargin}`}>
              <ul className={styles.unorderedList}>
                <li className={styles.ulItem}><strong>Security:</strong></li>
                <li className={styles.ulItem}>SSL security</li>
                <li className={styles.ulItem}>Cloudflare protection</li>
                <li className={styles.ulItem}>Secure forms</li>
                <li className={styles.ulItem}>Spam protection with reCAPTCHA</li>
              </ul>
            </div>
            <div className={`${styles.moreInfoColumn} ${styles.spaceBelow} ${styles.addTopMargin}`}>
              <ul className={styles.unorderedList}>
                <li className={styles.ulItem}><strong>Performance:</strong></li>
                <li>Mobile optimization</li>
                <li>Fast loading pages</li>
                <li>SEO-friendly architecture</li>
                <li>Cloudflare CDN</li>
                <li>Accessibility considerations</li>
                <li>Optimized images</li>
                <li>Spam protection with reCAPTCHA</li>
              </ul>
            </div>
            <div className={`${styles.moreInfoColumn} ${styles.spaceBelow} ${styles.addTopMargin}`}>
              <ul className={styles.unorderedList}>
                <li className={styles.ulItem}><strong>Technologies Used:</strong></li>
                <li className={styles.ulItem}>Next.js</li>
                <li className={styles.ulItem}>Node.js</li>
                <li className={styles.ulItem}>Cloudflare</li>
                <li className={styles.ulItem}>Redis</li>
                <li className={styles.ulItem}>MySQL</li>
                <li className={styles.ulItem}>Square</li>
              </ul>
            </div>
          </div>
        </section>
        <div id="contact" className={styles.addTopMargin}>
          <h2>Contact Us</h2>
          <h3 className="centered-text">Use this form to request a free consultation or to contact us.</h3>
          <ContactForm />
        </div>

        <div className={`${styles.buttonContainer} ${styles.spaceBelow}`}>
          <Link href="/#contact" className="buttonLink">Free consultation</Link>
          <Link href="tel:+14055198318" className="buttonLink">Call Us</Link>
        </div>
        
        <section className={`${styles.customDevelopmentSection} ${styles.sect}`}>
          <CustomDevelopmentTable />
        </section>

        <FAQ />

        <div className={styles.businessGrid}>
          <BusinessCard
            src="/images/manonphone.webp"
            alt="Lawyer talking on the phone."
          />
          <BusinessCard
            src="/images/meeting.webp"
            alt="People in a meeting smiling."
          />
          <BusinessCard
            src="/images/ladyatcomputer.webp"
            alt="Lady at a laptop computer smiling."
          />
          <BusinessCard src="/images/peopleingym.webp"
            alt="People in a gym." 
          />
          <BusinessCard
            src="/images/petcare.webp"
            alt="Dog having fur groomed."
          />
          <BusinessCard src="/images/dentalhygienist.webp" 
            alt="Dental hygienist cleaning a man's teeth." 
          />
          <BusinessCard
            src="/images/gardener.webp"
            alt="Gardener sitting down near plants."
          />
          <BusinessCard
            src="/images/catering.webp"
            alt="Catered food on a table."
          />
          <BusinessCard
            src="/images/carpetcleaning.webp"
            alt="Carpet being cleaned."
          />
          <BusinessCard src="/images/plumberlookingatpipe.webp" 
            alt="Plumber looking at a pipe."
          />
          <BusinessCard src="/images/hvacmenu.webp"
            alt="Technician touches HVAC menu." 
          />
          <BusinessCard src="/images/electricalreadingdevice.webp"
            alt="Technician takes electrical reading using a device."
          />
        </div>

        <div className={`${styles.buttonContainer} ${styles.spaceBelow}`}>
          <Link href="/#contact" className="buttonLink">Free consultation</Link>
          <Link href="tel:+14055198318" className="buttonLink">Call Us</Link>
        </div>
      </main>
    </>
  );
}