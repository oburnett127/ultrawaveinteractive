import Protected from "@/components/Protected";
import EditBlogPostForm from "@/components/EditBlogPostForm";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function EditBlogPage({ params }) {
  return (
    <Protected otpRequired>
      <main>
        <h1>Edit Blog Post</h1>

        <EditBlogPostForm id={params.id} />
      </main>
    </Protected>
  );
}