import Portfolio from '@/components/Portfolio.jsx';

export const metadata = {
  title: "Ultrawave Interactive portfolio for custom Websites & Software Development | Ultrawave Interactive",
  description:
    "Ultrawave Interactive portfolio for custom websites, web applications, mobile apps, and software development services.",
  alternates: {
    canonical: "https://ultrawaveinteractive.com/portfolio",
  },
  openGraph: {
    title: "Ultrawave Interactive",
    description: "Custom websites, software, and mobile apps.",
    url: "https://ultrawaveinteractive.com/portfolio",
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

export default async function PortfolioPage() {
  return (
      <main id="main-content">
        <Portfolio />
      </main>
  );
}
