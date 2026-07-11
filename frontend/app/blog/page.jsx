// frontend/app/blog/page.jsx
import Link from "next/link";
import "./blogList.css";

export const revalidate = 60;

export function generateMetadata() {
  return {
    title: "Blog — Ultrawave Interactive",
    description:
      "Articles on web design, SEO, performance optimization, and growing your online presence.",
    alternates: {
      canonical: "https://ultrawaveinteractive.com/blog",
    },
    openGraph: {
      title: "Ultrawave Interactive",
      description: "Custom websites, software, and mobile apps.",
      url: "https://ultrawaveinteractive.com/blog",
      siteName: "Ultrawave Interactive",
      images: [
        {
          url: "/images/revchart.webp",
          width: 500,
          height: 250,
        },
      ],
      type: "website",
    },
  };
}

export default async function BlogListPage() {
  let posts = [];
  let error = "";

  const backendUrl = process.env.BACKEND_INTERNAL_URL;

  if (!backendUrl) {

    console.log('Oklahoma');
    console.error("Missing BACKEND_INTERNAL_URL.");

    error = "The blog is temporarily unavailable.";
  } else {
    try {
      console.log('Texas');
      const res = await fetch(`${backendUrl}/api/blog/list`, {
        next: {
          revalidate: 60,
        },
      });

      console.log(res);
      console.log(res.status);
      if (!res.ok) {
        const responseText = await res.text();

        console.error("Blog list request failed:", {
          status: res.status,
          response: responseText,
        });

        console.log('test apples line 1');

        throw new Error(`Blog API returned HTTP ${res.status}.`);
      }

      console.log('test oranges line 2');

      const data = await res.json();

      console.log("Blog list API response:", data);

      posts = Array.isArray(data.posts) ? data.posts : [];

      if (!Array.isArray(data.posts)) {
        console.error(
          "Blog API response did not contain a posts array:",
          data
        );
      }
    } catch (err) {
      console.error("Failed to load blog posts:", err);

      error = "The blog is temporarily unavailable.";
    }
  }

  return (
    <main>
      <h1>Blog</h1>

      {error && <p role="alert">{error}</p>}

      {!error && posts.length === 0 && (
        <p>No blog posts have been published yet.</p>
      )}

      {posts.length > 0 && (
        <ul>
          {posts.map((post) => (
            <li key={post.id}>
              <Link href={`/blog/${post.slug}`}>
                {post.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}