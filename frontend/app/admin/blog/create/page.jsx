// app/blog/create/page.jsx
import CreatePostClient from "@/components/CreatePostClient.jsx";
import Protected from '@/components/Protected.jsx';

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CreatePostPage() {
  return (
    <Protected>
      <CreatePostClient />
    </Protected>    
  );
}
