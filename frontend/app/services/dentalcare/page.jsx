import DentalCareLanding from '@/components/DentalCareLanding.jsx';

export const metadata = {
  title: "Common Challenges Dental Care Providers Face Online | Ultrawave Interactive",
  description:
    "Operational challenges faced by dental care providers and how custom software solutions can help.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/services/dentalcare",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/services/dentalcare",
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

export default async function DentalCarePage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <DentalCareLanding />
      </main>
  );
}
