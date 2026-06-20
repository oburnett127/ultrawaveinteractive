// app/blog/page.jsx
import Link from "next/link";
import "./blogList.css";

// ---------------------------------------------
// ISR: revalidate blog list every 60 seconds
// ---------------------------------------------
export const revalidate = 60;

// ---------------------------------------------
// SEO metadata (replaces <Head />)
// ---------------------------------------------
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

function getBackendUrl() {
  return (
    process.env.NEXT_PUBLIC_BACKEND_URL
  );
}

export default async function BlogListPage() {
  const backendUrl = getBackendUrl();
  let posts = [];
  let error = null;

  if(backendUrl) {
    try {
      const res = await fetch('api/blog/list', {
        credentials: "include",
        next: { revalidate: 60 },
      });

      if (res.ok) {
        const data = await res.json();
        posts = Array.isArray(data.posts) ? data.posts : [];
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      // DO NOT throw — allow ISR to recover later
    }
  }

  return (
    <main>
      <h1>Blog</h1>

      {posts.length === 0 && (
        <p>Blog posts will appear shortly.</p>
      )}

      <ul>
        {posts.map((post) => (
          <li key={post.id}>
            <Link href={`/blog/${post.slug}`}>{post.title}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}