import StarIcon from "@mui/icons-material/Star";
import TimerIcon from "@mui/icons-material/Timer";
import FAQ from '@/components/FAQ.jsx';
import ContactForm from "../components/ContactForm.jsx";
import Link from "next/link";
import BusinessCard from "../components/BusinessCard.jsx";
import FeatureItem from "../components/FeatureItem.jsx";
import Image from "next/image";
import CustomDevelopmentTable from "@/components/CustomDevelopmentTable.jsx";

/* ----------------------------------
   SEO (App Router way)
---------------------------------- */
export const metadata = {
  title: "Ultrawave Interactive Web Design | Home",
  description:
    "Ultrawave Interactive provides custom web design/development and technology solutions tailored to your unique business needs. Based in the USA, we offer affordable and quality services nationwide."
};

/* ----------------------------------
   Server-side data fetch
---------------------------------- */
async function getPosts() {
  try {
    const res = await fetch('api/list', {
      credentials: "include",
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
    "@context": "http://schema.org",
    "@type": "ProfessionalService",
    "name": "Ultrawave Interactive Web Design",
    "image": "/images/meeting.jpg",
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
        <section className="heroSection">

          <div className="heroRow">

            {/* LEFT COLUMN */}
            <div className="heroColumn leftColumn">

              <div className="leftImageContainer">
                <Image
                  src="/images/handholdingmenu.jpg"
                  alt="Hand holding a digital menu."
                  width={600}
                  height={300}
                  className="leftImage"
                />
              </div>

              <FeatureItem icon={<StarIcon />} label="Quality Work" />

              <div className="businessLinks">
                <Link href="/services/law-firms">
                  Websites for Law Firms
                </Link>
                <Link href="/services/marketing">
                  Websites for Marketing
                </Link>
                <Link href="/services/online-coaching">
                  Websites for Online Coaching
                </Link>
                <Link href="/services/fitness">
                  Websites for Fitness Training/Gyms
                </Link>
                <Link href="/services/petcare">
                  Websites for Pet Care
                </Link>
                <Link href="/services/dental">
                  Websites for Dental Care
                </Link>
                <Link href="/services/landscaping">
                  Websites for Landscaping
                </Link>
                <Link href="/services/catering">
                  Websites for Catering
                </Link>
                <Link href="/services/hvac">
                  Websites for HVAC/Electrical/Plumbing/Cleaning Services
                </Link>
              </div>
            </div>

            {/* CENTER COLUMN */}
            <div className="heroColumn centerColumn">

              <div className="heroImageContainer">
                <Image
                  src="/images/rocketclock-min.jpg"
                  alt="Flying rocket clock."
                  priority
                  width={1200}
                  height={600}
                  className="hero"
                />
              </div>

              <FeatureItem
                icon={<TimerIcon />}
                label="Timely Service"
              />

              <p className="centeredHeroText">
                I replace slow builder platform websites with{" "}
                <strong>high-performance</strong> custom websites!
                I do not use website design templates!
              </p>
            </div>
            {/* RIGHT COLUMN */}
            <div className="heroColumn rightColumn">

              <div className="rightImageContainer">
                <Image
                  src="/images/revchart-min.jpg"
                  alt="Revenue chart showing an increase in revenue."
                  width={600}
                  height={300}
                  className="rightImage"
                />

                <p className="revenueText">
                  Increased Revenue
                </p>
              </div>

              <section className="blogSection">
                <h2>Blog</h2>

                {posts.length === 0 ? (
                  <p>No posts found.</p>
                ) : (
                  <ul className="blogList">
                    {posts.map((post) => (
                      <li key={post.id}>
                        <Link href={`/blog/${post.slug}`}>
                          {post.title || "Untitled Post"}
                        </Link>

                        <span className="whiteText">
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
            </div>
          </div>
        </section>
        
        <section className="moreInfoSection">

          <div className="moreInfoRow">

            {/* LEFT COLUMN */}
            <div className="moreInfoColumn">
              <ul>
                <li><strong><b>What I do:</b></strong></li>
                <li>Custom business websites</li>
                <li>SEO-focused page structure</li>
                <li>Mobile responsive layouts</li>
                <li>Website speed optimization</li>
                <li>Contact forms and lead generation</li>
                <li>Secure payment integration</li>
                <li>Booking systems</li>
                <li>Blog systems</li>
                <li>Ongoing maintenance</li>
                <li>Cloudflare protection and security hardening</li>
              </ul>
            </div>
            <div className="moreInfoColumn">
              <ul>
                <li><strong><b>Technologies Used:</b></strong></li>
                <li>Next.js</li>
                <li>Node.js</li>
                <li>Cloudflare</li>
                <li>Redis</li>
                <li>MySQL</li>
                <li>Square</li>
              </ul>
            </div>
            <div className="moreInfoColumn">
              <strong><b>The Process - How it Works:</b></strong>
              <ol>
                <li>Discovery Call</li>
                <li>Design & Planning</li>
                <li>Development & Testing</li>
                <li>Launch & Support</li>
              </ol>
            </div>
            <div className="moreInfoColumn">
              <strong><b>Security:</b></strong>
              <ul>
                <li>SSL security</li>
                <li>Cloudflare protection</li>
                <li>Secure forms</li>
                <li>Spam protection with reCAPTCHA</li>
              </ul>
            </div>
            <div className="moreInfoColumn">
              <strong><b>Performance:</b></strong>
              <ul>
                <li>Mobile optimization</li>
                <li>Fast loading pages</li>
                <li>SEO-friendly architecture</li>
                <li>Cloudflare CDN</li>
                <li>Accessibility considerations</li>
                <li>Optimized images</li>
                <li>Spam protection with reCAPTCHA</li>
              </ul>
            </div>
          </div>
          </section>
        <div id="contact-form">
          <ContactForm />
        </div>

        <CustomDevelopmentTable />

        <FAQ />

        <div className="businessGrid">
          <BusinessCard
            src="/images/manonphone.jpg"
            alt="Lawyer talking on the phone."
          />
          <BusinessCard
            src="/images/meeting.jpg"
            alt="People in a meeting smiling."
          />
          <BusinessCard
            src="/images/ladyatcomputer.jpg"
            alt="Lady at a laptop computer smiling."
          />
          <BusinessCard src="/images/peopleingym.jpg"
            alt="People in a gym." 
          />
          <BusinessCard
            src="/images/petcare.jpg"
            alt="Dog having fur groomed."
          />
          <BusinessCard src="/images/dentalhygienist.jpg" 
            alt="Dental hygienist at work." 
          />
          <BusinessCard
            src="/images/gardener.jpg"
            alt="Gardener sitting down near plants."
          />
          <BusinessCard
            src="/images/catering.jpg"
            alt="Catered food on a table."
          />
          <BusinessCard
            src="/images/carpetcleaning.jpg"
            alt="Carpet being cleaned."
          />
          <BusinessCard src="/images/plumberlookingatpipe.jpg" 
            alt="Plumber looking at a pipe."
          />
          <BusinessCard src="/images/hvacmenu.jpg"
            alt="Technician touches HVAC menu." 
          />
          <BusinessCard src="/images/electricalreadingdevice.jpg"
            alt="Technician takes electrical reading using a device."
          />
        </div>
        <div className="uiDesignContainer">
          <Image
            src="/images/uidesign.jpg"
                  alt="User interface design app in use."
                  width={1200}
                  height={600}
                  className="sideImage"
          />
        </div>
      </main>
    </>
  );
}