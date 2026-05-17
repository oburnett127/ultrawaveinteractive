// app/blog/create/page.jsx
import CreatePostClient from "./CreatePostClient";
import Protected from '@/components/Protected.jsx';

export default async function CreatePostPage() {
  return (
    <Protected>
      <CreatePostClient />
    </Protected>    
  );
}
