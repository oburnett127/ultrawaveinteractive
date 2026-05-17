import StarIcon from "@mui/icons-material/Star";
import TimerIcon from "@mui/icons-material/Timer";
import { Box, Stack } from "@mui/material";
import ContactForm from "../components/ContactForm.jsx";
import Link from "next/link";
import BusinessCard from "../components/BusinessCard.jsx";
import FeatureItem from "../components/FeatureItem.jsx";
import Image from "next/image";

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
        <Box display="flex" justifyContent="center" minHeight="20vh">
          <Stack 
            direction="row"
            spacing={4}
            alignItems="start"
            justifyContent="center" >
              <div className="leftImageContainer">
                <Image
                  src="/images/handholdingmenu.jpg"
                  alt="Hand holding a digital menu."
                  width={600}
                  height={300}
                  className="leftImage"
                ></Image>
              </div>

              <FeatureItem icon={<StarIcon />} label="Quality Work" />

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

              <FeatureItem icon={<TimerIcon />} label="Timely Service" />

              <div className="rightImageContainer">
                <Image
                  src="/images/revchart-min.jpg"
                  alt="Revenue chart showing an increase in revenue."
                  width={600}
                  height={300}
                  className="rightImage"
                ></Image>
                <p>Increased Revenue</p>
              </div>
          </Stack>
        </Box>

        <p className="centered-text space-above-below">
          I replace slow website builders with high-performance custom websites!
        </p>

        <section>
          <h2>Blog</h2>

          {posts.length === 0 ? (
            <p>No posts found.</p>
          ) : (
            <ul className="large-text">
              {posts.map((post) => (
                <li key={post.id}>
                  <Link href={`/blog/${post.slug}`}>
                    {post.title || "Untitled Post"}
                  </Link>{" "}
                  <span className="white-text">
                    ({new Date(post.createdAt).toLocaleDateString()})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="business-types">
          {items.map((item, index) => (
            <span key={item} className="business-item">
              {item}
              {index !== items.length - 1 && (
                <span className="separator">&middot;</span>
              )}
            </span>
          ))}
        </div>

        <div id="contact-form">
          <ContactForm />
        </div>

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
            src="/images/petcare.jpg"
            alt="Dog having fur groomed."
          />
          <BusinessCard
            src="/images/gardener.jpg"
            alt="Gardener sitting down near plants."
          />
          <BusinessCard src="/images/dentalhygienist.jpg" 
            alt="Dental hygienist at work." 
          />
          <BusinessCard src="/images/peopleingym.jpg"
            alt="People in a gym." 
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