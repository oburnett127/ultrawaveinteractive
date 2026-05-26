import LandscapingLanding from '@/components/LandscapingLanding.jsx';

export const metadata = {
  title: "",
  description: "",
};

export default async function LandscapingPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <LandscapingLanding />
      </main>
  );
}
