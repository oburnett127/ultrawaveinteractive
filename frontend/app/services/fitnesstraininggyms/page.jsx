import FitnessTrainingGymsLanding from '@/components/FitnessTrainingGymsLanding.jsx';

export const metadata = {
  title: "Common Challenges Gyms and Fitness Training Businesses Face Online | Ultrawave Interactive",
  description:
    "Operational challenges faced by gyms and fitness training businesses and how custom software solutions can help.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/services/fitnesstraininggyms",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/services/fitnesstraininggyms",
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

export default async function FitnessTrainingGymsPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <FitnessTrainingGymsLanding />
      </main>
  );
}
