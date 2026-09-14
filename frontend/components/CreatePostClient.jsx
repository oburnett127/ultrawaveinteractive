"use client";

import { useState, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Protected from "@/components/Protected.jsx";
import "./CreatePost.module.css";

const subscribeHydration = () => () => {};
export default function CreatePostClient() {
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  return hydrated ? <CreatePostForm /> : null;
}
function CreatePostForm() {
  const router = useRouter();
  const [restored] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('blog.create.intent') || 'null'); }
    catch { return { invalid: true }; }
  });
  const intent = useRef(restored?.invalid ? null : restored);

  const [title, setTitle] = useState(restored?.title || "");
  const [content, setContent] = useState(restored?.content || "");
  const [error, setError] = useState(restored?.invalid ? "Unable to restore the pending publication. Check existing posts before publishing again." : "");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();

    setError("");
    setLoading(true);

    if (!title.trim() || !content.trim()) {
      setError("Title and content cannot be empty.");
      setLoading(false);
      return;
    }

    try {
      // Retain the immutable intent across ambiguous responses and page reloads.
      intent.current ||= JSON.parse(sessionStorage.getItem('blog.create.intent') || 'null');
      intent.current ||= { requestId: crypto.randomUUID(), title, content };
      sessionStorage.setItem('blog.create.intent', JSON.stringify(intent.current));
      if (intent.current.title !== title || intent.current.content !== content) {
        setError('Retry the original title and content to confirm the pending publication first.');
        return;
      }
      const res = await fetch("/api/blog/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(intent.current),
        signal: AbortSignal.timeout(15000),
      });

      if (res.status === 429) {
        setError("You're posting too fast. Please wait before retrying.");
        return;
      }

      let data;

      try {
        data = await res.json();
      } catch (err) {
        console.error("Could not parse server response as JSON:", err);

        setError(
          res.ok
            ? "Invalid server response."
            : `Request failed (${res.status}).`
        );

        return;
      }

      if (!res.ok) {
        if (res.status === 400) { sessionStorage.removeItem('blog.create.intent'); intent.current = null; }
        let message = `Request failed (${res.status})`;

        if (data?.message) {
          message = data.message;
        } else if (data?.error) {
          message = data.error;
        }

        if (res.status >= 500) {
          message =
            data?.message || "Server error — please try again later.";
        }

        setError(message);
        return;
      }

      const createdSlug = data?.post?.slug || data?.slug;

      if (!createdSlug) {
        console.error(
          "Successful response did not include a slug:",
          data
        );

        setError("Unexpected server response.");
        return;
      }

      sessionStorage.removeItem('blog.create.intent');
      intent.current = null;
      router.push(`/blog/${createdSlug}`);
    } catch (err) {
      console.error("Create post request failed:", err);

      setError("Unable to reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Protected otpRequired>
      <main id="main-content" className="create-post-container">
        <form onSubmit={handleSubmit} noValidate>
          <h1>Create Blog Post</h1>

          {error && <p className="error-text">{error}</p>}

          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
            required
            disabled={loading}
          />

          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={20}
            placeholder="Write your blog content here in Markdown format..."
            required
            disabled={loading}
          />

          <button type="submit" disabled={loading}>
            {loading ? "Publishing..." : "Publish"}
          </button>
        </form>
      </main>
    </Protected>
  );
};