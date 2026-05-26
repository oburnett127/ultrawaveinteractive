import FitnessTrainingGymsLanding from '@/components/FitnessTrainingGymsLanding.jsx';

export const metadata = {
  title: "",
  description: "",
};

export default async function FitnessTrainingGymsPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <FitnessTrainingGymsLanding />
      </main>
  );
}
