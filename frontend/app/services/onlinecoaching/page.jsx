import OnlineCoachingLanding from '@/components/OnlineCoachingLanding.jsx';

export const metadata = {
  title: "",
  description: "",
};

export default async function OnlineCoachingPage() {
  return (
      <main id="main-content">
        {/* need to add pricing and CTA, 'portfolio' link, social links in footer */}
        <OnlineCoachingLanding />
      </main>
  );
}
