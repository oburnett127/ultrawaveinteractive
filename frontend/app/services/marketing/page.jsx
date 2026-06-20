import MarketingLanding from '@/components/MarketingLanding.jsx';

export const metadata = {
  title: "Common Challenges Marketing Businesses Face Online | Ultrawave Interactive",
  description:
    "Operational challenges faced by marketing businesses and how custom software solutions can help.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/services/marketing",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/services/marketing",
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

export default async function MarketingPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <MarketingLanding />
      </main>
  );
}
