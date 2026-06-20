import LawFirmsLanding from '@/components/LawFirmsLanding.jsx';

export const metadata = {
  title: "Common Challenges Law Firms Face Online | Ultrawave Interactive",
  description:
    "Operational challenges faced by law firms and how custom software solutions can help.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/services/lawfirms",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/services/lawfirms",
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

export default async function LawFirmsPage() {
  return (
      <main id="main-content">
        <LawFirmsLanding />
      </main>
  );
}
