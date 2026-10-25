// app/blog/[slug]/page.jsx
import { connection } from "next/server";
import { notFound } from "next/navigation";
import Link from "next/link";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { createBlogReader } from "@/lib/blogData.cjs";
import { serializeJsonLd } from "@/lib/serializeJsonLd.cjs";
import { validateFrontendConfig } from "@/lib/productionConfig.cjs";
import BlogAdminControls from "@/components/BlogAdminControls";
import "./blogPost.css";

// ---------------------------------------------
// Runtime rendering with validated-data caching
// ---------------------------------------------
export const dynamicParams = true;

// ---------------------------------------------
// Helpers
// ---------------------------------------------
function buildDescriptionFromHtml(html, maxLength = 160) {
  if (typeof html !== "string") return "";
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return text.length <= maxLength
    ? text
    : text.slice(0, maxLength).trimEnd() + "…";
}

const { siteOrigin: SITE_URL } = validateFrontendConfig(process.env);
const blogUrl = slug => new URL(`/blog/${encodeURIComponent(slug)}`, SITE_URL).href;

const reader = createBlogReader({ cache: unstable_cache, fetchImpl: fetch, env: process.env });
// Share the same validated post between metadata and the page in one render.
const getPost = cache(async slug => {
  // Covers both metadata and page rendering without disabling the Data Cache.
  await connection();
  const post = await reader.getBlogPost(slug);
  if (!post) notFound();
  return post;
});

// No build-time slug discovery: every slug is resolved at request time.

// ---------------------------------------------
// Metadata
// ---------------------------------------------
export async function generateMetadata({ params }) {
  const { slug } = await params;
  
  const post = await getPost(slug);

  const url = blogUrl(post.slug);
  const title = `${post.title} | Ultrawave Interactive`;
  const description = buildDescriptionFromHtml(post.content || "");

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "article",
      title,
      description,
      url,
      siteName: "Ultrawave Interactive",
      images: [`${SITE_URL}/images/revchart.webp`],
      publishedTime: post.createdAt || undefined,
      modifiedTime: post.updatedAt || post.createdAt || undefined,
    },
  };
}

// ---------------------------------------------
// Page
// ---------------------------------------------
export default async function BlogPostPage({ params }) {
  const { slug } = await params;
  const post = await getPost(slug);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: buildDescriptionFromHtml(post.content || ""),
    datePublished: post.createdAt,
    dateModified: post.updatedAt || post.createdAt,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": blogUrl(post.slug),
    },
    author: {
      "@type": "Organization",
      name: "Ultrawave Interactive",
    },
    publisher: {
      "@type": "Organization",
      name: "Ultrawave Interactive",
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/images/revchart.webp`,
      },
    },
    image: [`${SITE_URL}/images/revchart.webp`],
  };

  const formattedDate = new Date(post.createdAt).toLocaleDateString(
    "en-US",
    {
      year: "numeric",
      month: "long",
      day: "numeric",
    }
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(jsonLd),
        }}
      />

      <main id="main-content">
        <BlogAdminControls postId={post.id} />

        <article className="blog-post-container">
          <h1 className="blog-title">{post.title}</h1>

          <p className="blog-date">
            Published{" "}
            <time dateTime={post.createdAt}>
              {formattedDate}
            </time>
          </p>

          <div
            className="blog-content"
            dangerouslySetInnerHTML={{
              __html: post.content,
            }}
          />
        </article>

        <p>
          <Link href="/blog">
            Back to main blog page
          </Link>
        </p>
      </main>
    </>
  );
}
