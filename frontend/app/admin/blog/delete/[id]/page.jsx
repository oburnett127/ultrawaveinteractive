import Protected from "@/components/Protected";
import DeleteBlogPostConfirm from "@/components/DeleteBlogPostConfirm";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function DeleteBlogPage({ params }) {
  const { id } = await params;
  
  return (
    <Protected otpRequired>
      <main>
        <h1>Delete Blog Post</h1>

        <DeleteBlogPostConfirm id={id} />
      </main>
    </Protected>
  );
}