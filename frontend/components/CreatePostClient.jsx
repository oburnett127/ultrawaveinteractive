"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Protected from "@/components/Protected.jsx";
import "./CreatePost.module.css";

export default function CreatePostClient() {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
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
      const res = await fetch("/api/blog/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          title,
          content,
        }),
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

      console.log("Create blog response:", data);

      if (!res.ok) {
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