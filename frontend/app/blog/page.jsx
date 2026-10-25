// frontend/app/blog/page.jsx
import Link from "next/link";
import { connection } from "next/server";
import { unstable_cache } from "next/cache";
import { createBlogReader } from "@/lib/blogData.cjs";
import "./blogList.css";

// Render on request; the shared reader retains 60-second validated-data caching.
const { getBlogList } = createBlogReader({ cache: unstable_cache, fetchImpl: fetch, env: process.env });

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
  await connection();
  const posts = await getBlogList();

  return (
    <main>
      <h1>Blog</h1>

      {posts.length === 0 && (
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