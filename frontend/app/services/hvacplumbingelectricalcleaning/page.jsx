import HVACPlumbingElectricalCleaningLanding from '@/components/HVACPlumbingElectricalCleaningLanding.jsx';

export const metadata = {
  title: "Common Challenges Service Businesses Face Online | Ultrawave Interactive",
  description:
    "Operational challenges faced by service businesses and how custom software solutions can help.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/services/hvacplumbingelectricalcleaning",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/services/hvacplumbingelectricalcleaning",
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

export default async function HVACPlumbingElectricalCleaningPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <HVACPlumbingElectricalCleaningLanding />
      </main>
  );
}
