import LawFirmsLanding from '@/components/LawFirmsLanding.jsx';

export const metadata = {
  title: "",
  description: "",
};

export default async function LawFirmsPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <LawFirmsLanding />
      </main>
  );
}
