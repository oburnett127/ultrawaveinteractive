import LandscapingLanding from '@/components/LandscapingLanding.jsx';

export const metadata = {
  title: "Common Challenges Landscaping Businesses Face Online | Ultrawave Interactive",
  description:
    "Operational challenges faced by landscaping businesses and how custom software solutions can help.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/services/landscaping",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/services/landscaping",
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

export default async function LandscapingPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <LandscapingLanding />
      </main>
  );
}
