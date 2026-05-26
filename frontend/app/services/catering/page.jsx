import CateringLanding from '@/components/CateringLanding.jsx';

export const metadata = {
  title: "",
  description: "",
};

export default async function CateringPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <CateringLanding />
      </main>
  );
}
