import PetCareLanding from '@/components/PetCareLanding.jsx';

export const metadata = {
  title: "",
  description: "",
};

export default async function PetCarePage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <PetCareLanding />
      </main>
  );
}
