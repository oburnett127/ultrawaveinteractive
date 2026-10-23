// app/blog/[slug]/page.jsx
import { notFound } from "next/navigation";
import Link from "next/link";
import { serializeJsonLd } from "@/lib/serializeJsonLd.cjs";
import { validateFrontendConfig } from "@/lib/productionConfig.cjs";
import BlogAdminControls from "@/components/BlogAdminControls";
import "./blogPost.css";

// ---------------------------------------------
// ISR
// ---------------------------------------------
export const revalidate = 60;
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

const { backendOrigin: BACKEND_INTERNAL_URL, siteOrigin: SITE_URL } = validateFrontendConfig(process.env);
const blogUrl = slug => new URL(`/blog/${encodeURIComponent(slug)}`, SITE_URL).href;

async function fetchJson(url, { revalidateSeconds = 60, timeoutMs = 6000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      next: { revalidate: revalidateSeconds },
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }

    const json = await res.json();

    return {
      ok: true,
      status: res.status,
      data: json.post ?? json,
    };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: err };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------
// Static params
// ---------------------------------------------
export async function generateStaticParams() {
  if (!BACKEND_INTERNAL_URL) return [];

  try {
    const res = await fetch(`${BACKEND_INTERNAL_URL}/api/blog/list?limit=200`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) return [];

    const data = await res.json();
    return Array.isArray(data.posts)
      ? data.posts.map((p) => ({ slug: p.slug }))
      : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------
// Metadata
// ---------------------------------------------
export async function generateMetadata({ params }) {
  const { slug } = await params;
  
  const fallback = {
    title: "Blog | Ultrawave Interactive",
    description:
      "Read web design tips, performance insights, and digital strategy articles from Ultrawave Interactive.",
    alternates: {
      canonical: blogUrl(slug),
    },
    openGraph: {
      type: "article",
      title: "Blog | Ultrawave Interactive",
      description:
        "Read web design tips, performance insights, and digital strategy articles from Ultrawave Interactive.",
      url: blogUrl(slug),
      siteName: "Ultrawave Interactive",
      images: [`${SITE_URL}/images/revchart.webp`],
    },
  };

  if (!BACKEND_INTERNAL_URL) return fallback;

  const result = await fetchJson(`${BACKEND_INTERNAL_URL}/api/blog/${encodeURIComponent(slug)}`);

  if (!result.ok || !result.data) {
    if (result.status === 404 || (result.ok && !result.data)) notFound();
    return fallback;
  }

  const post = result.data;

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
  if (!BACKEND_INTERNAL_URL) {


    return (
      <main id="main-content">
        <article className="blog-post-container">
          <h1 className="blog-title">Blog Unavailable</h1>
          <p className="blog-error">
            The blog service is temporarily unavailable.
          </p>
        </article>
      </main>
    );
  }

  const { slug } = await params;

 const result = await fetchJson(
  `${BACKEND_INTERNAL_URL}/api/blog/${encodeURIComponent(slug)}`
  );

  if (!result.ok) {
    if (result.status === 404) {
      notFound();
    }

    console.error("Blog post fetch failed", {
      slug,
      status: result.status,
      error: result.error?.message ?? null,
    });

    throw new Error("Failed to load blog post");
  }

  const post = result.data;

  if (!post) {
    notFound();
  }

  if (!post) notFound();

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
