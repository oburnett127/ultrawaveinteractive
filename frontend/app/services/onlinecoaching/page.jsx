import OnlineCoachingLanding from '@/components/OnlineCoachingLanding.jsx';

export const metadata = {
  title: "Common Challenges Online Coaching Businesses Face Online | Ultrawave Interactive",
  description:
    "Discover common website, marketing, booking, and operational challenges faced by marketing businesses and how custom software solutions can help.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/services/onlinecoaching",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/services/onlinecoaching",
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

export default async function OnlineCoachingPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <OnlineCoachingLanding />
      </main>
  );
}
