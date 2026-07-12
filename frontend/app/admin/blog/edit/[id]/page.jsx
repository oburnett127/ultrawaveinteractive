import Protected from "@/components/Protected";
import EditBlogPostForm from "@/components/EditBlogPostForm";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function EditBlogPage({ params }) {
  const { id } = await params;

  return (
    <Protected otpRequired>
      <main>
        <h1>Edit Blog Post</h1>

        <EditBlogPostForm id={id} />
      </main>
    </Protected>
  );
}