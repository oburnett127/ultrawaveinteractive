import MarketingLanding from '@/components/MarketingLanding.jsx';

export const metadata = {
  title: "",
  description: "",
};

export default async function MarketingPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <MarketingLanding />
      </main>
  );
}
