import PetCareLanding from '@/components/PetCareLanding.jsx';

export const metadata = {
  title: "Common Challenges Pet Care Businesses Face Online | Ultrawave Interactive",
  description:
    "Discover common website, marketing, booking, and operational challenges faced by pet care businesses and how custom software solutions can help.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/services/petcare",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/services/petcare",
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

export default async function PetCarePage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <PetCareLanding />
      </main>
  );
}
