import DentalCareLanding from '@/components/DentalCareLanding.jsx';

export const metadata = {
  title: "",
  description: "",
};

export default async function DentalCarePage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <DentalCareLanding />
      </main>
  );
}
