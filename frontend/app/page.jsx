import FAQ from '@/components/FAQ.jsx';
import ContactForm from "@/components/ContactForm.jsx";
import Link from "next/link";
import BusinessCard from "@/components/BusinessCard.jsx";
import Image from "next/image";
import CustomDevelopmentTable from "@/components/CustomDevelopmentTable.jsx";
import PricingComparisonTable from "@/components/PricingComparisonTable.jsx";
import RecentBlogPosts from "@/components/RecentBlogPosts";
import styles from '@/styles/home.module.css';
import styles2 from '@/components/CustomDevelopmentTable.module.css';

/* ----------------------------------
   SEO (App Router way)
---------------------------------- */
export const metadata = {
  title: "Ultrawave Interactive | Free Custom Websites, Free Software & Mobile Apps, Technology Management",
  description:
    "Free custom website design, free web application development, free mobile app development, payment integrations, accessibility, and SEO services for businesses in the United States.",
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

export default function Home() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    "name": "Ultrawave Interactive Web Design",
    "image": "https://ultrawaveinteractive.com/images/revchart.webp",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "5620 NW 103rd Street",
      "addressLocality": "Oklahoma City",
      "addressRegion": "OK",
      "addressCountry": "USA"
    },
    "description":
      "Providing customized websites and technology solutions across the United States. Dedicated to quality and client satisfaction.",
    "telephone": "+14052044583",
    "areaServed": "United States",
    "url": "https://ultrawaveinteractive.com",
    "openingHours": "Su-Sa 10:00-18:00"
  };

  return (
    <>
      {/* JSON-LD */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <main id="main-content">
        <section className={styles.heroSection}>
          <h1 className={styles.centeredHeroText}>
            I build free software/mobile apps and replace slow builder platform
            websites with{" "}
            <strong>high-performance</strong> free custom websites for businesses
            in the United States.
          </h1>
          <div className={`${styles.buttonContainer} ${styles.spaceBelow}`}>
              <Link href="/#contact" className="buttonLink">Email Us / Free consultation</Link>
              <Link href="tel:+14052044583" className="buttonLink">Call Us</Link>
              <Link href="/#pricing" className="buttonLink">See pricing</Link>
              <Link href="/portfolio" className="buttonLink">View Portfolio</Link>
          </div>
          <div id="pricing" className={styles.fullWidthSection}>
            <PricingComparisonTable />
          </div>
          <section className={`${styles2.section} ${styles.fullWidthSection}`}>
            <h2 className={styles2.heading}>Monthly Maintenance Services: $200 per month</h2>

            <div className={styles2.tableWrapper}>
              <table className={styles2.comparisonTable}>
                <tbody>
                  <tr><td>Security Maintenance/Software Dependency Updates</td></tr>
                  <tr><td>Website/Application Monitoring Including Performance Monitoring</td></tr>
                  <tr><td>Log Review and Analysis</td></tr>
                  <tr><td>Small Content Updates</td></tr>
                  <tr><td>Phone/Email Tech Support for the Website or Web Application</td></tr>
                  <tr><td>Third Party Software Configuration Maintenance</td></tr>
                  <tr><td>Automated Backups</td></tr>
                  <tr><td>SSL Certificate and Domain Monitoring</td></tr>
                  <tr><td>Hosting Management</td></tr>
                </tbody>
              </table>
            </div>
          </section>
          <div className={styles.feeNoteText}>
            All projects will involve at least 2 rounds of revisions.
          </div>
          <div id="contact" className={styles.fullWidthSection}>
            <h2>Contact Us</h2>
            <p className={styles.contactIntro}>Use this form to email us or request a free consultation.</p>
            <ContactForm />
          </div>

          <div className={styles.fullWidthSection}><FAQ /></div>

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
            </div>

            <RecentBlogPosts />

            <div className={styles.businessLinks}>
              <Link href="/blog">
                Blog Page
              </Link>
            </div>
          </div>

          <div className={`${styles.heroColumn} ${styles.leftColumn}`}>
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
                  <Link href="/services/service">
                    Service Businesses
                  </Link>
                  <p className={styles.listStartText}>and more...</p>
                </div>
            </div>
          </section>
        
        <hr className={styles.divider} />

        <div className={`${styles.buttonContainer} ${styles.spaceBelow}`}>
          <Link href="/#contact" className="buttonLink">Email Us / Free consultation</Link>
          <Link href="tel:+14052044583" className="buttonLink">Call Us</Link>
        </div>

        <section className={`${styles.moreInfoSection} ${styles.sect} ${styles.addTopMargin}`}>
          <div className={`${styles.moreInfoRow} ${styles.addTopMargin}`}>
            {/* LEFT COLUMN */}
            <div className={`${styles.moreInfoColumn} ${styles.spaceBelow} ${styles.addTopMargin}`}>
              <ul className={styles.unorderedList}>
                <li className={styles.ulItem}><strong>Some of the things I work on:</strong></li>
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

        <div className={`${styles.buttonContainer} ${styles.spaceBelow}`}>
          <Link href="/#contact" className="buttonLink">Email Us / Free consultation</Link>
          <Link href="tel:+14052044583" className="buttonLink">Call Us</Link>
        </div>
        
        <section className={`${styles.customDevelopmentSection} ${styles.sect}`}>
          <CustomDevelopmentTable />
        </section>

        <div className={`${styles.heroColumn} ${styles.centerColumn}`}>
          <div className={styles.heroImageContainer}>
            <Image
              src="/images/rocketclock.webp"
              alt="Flying rocket clock."
              width={1200}
              height={600}
              className={styles.hero}
              sizes="(max-width: 768px) 100vw, 1200px"
            />
          </div>
          <h2>Fast Loading Pages</h2>
        </div>

        {/* <div className={styles.businessGrid} role="region" aria-label="Examples of industries we serve" tabIndex={0}>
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
          <BusinessCard src="/images/plumberlookingatpipe.webp" 
            alt="Plumber looking at a pipe."
          />
          <BusinessCard src="/images/hvacmenu.webp"
            alt="Technician touches HVAC menu." 
          />
          <BusinessCard src="/images/electricalreadingdevice.webp"
            alt="Technician takes electrical reading using a device."
          />
        </div> */}

        <div className={`${styles.buttonContainer} ${styles.spaceBelow}`}>
          <Link href="/#contact" className="buttonLink">Email Us / Free consultation</Link>
          <Link href="tel:+14052044583" className="buttonLink">Call Us</Link>
        </div>
      </main>
    </>
  );
}