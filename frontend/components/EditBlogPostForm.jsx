"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Protected from "@/components/Protected.jsx";
import "./CreatePost.module.css";

export default function EditBlogPostForm() {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const post = fetch(`/api/blog/${id}`, {
        credentials: "include"
    })

    setTitle(post.title);
    setContent(post.content);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage("");
    setLoading(true);

    if (!title.trim() || !content.trim()) {
      setMessage("Title and content cannot be empty.");
      setLoading(false);
      return;
    }

    try {
      await fetch(`/api/blog/${id}`, {
        method: "PUT",
        credentials: "include",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ title, content })
      });

      if (res.status === 429) {
        setMessage("You're posting too fast. Please wait before retrying.");
        setLoading(false);
        return;
      }

      if (!res.ok) {
        let message = `Request failed (${res.status})`;

        try {
          const data = await res.json();
          if (data?.error) message = data.error;
        } catch {}

        if (res.status >= 500) {
          message = "Server error — please try again later.";
        }

        setMessage(message);
        setLoading(false);
        return;
      }

      let data;
      try {
        data = await res.json();
      } catch {
        setMessage("Invalid server response.");
        setLoading(false);
        return;
      }

      setMessage(message);

      if (data?.slug) {
        router.push(`/blog/${data.slug}`);
      } else {
        setMessage("Unexpected server response.");
      }
    } catch (err) {
      setMessage("Unable to reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Protected otpRequired>
      <main id="main-content" className="create-post-container">
        <form onSubmit={handleSubmit} noValidate>
          <h1>Create Blog Post</h1>

          {message && <p className="error-text">{message}</p>}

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
            {loading ? "Saving..." : "Save"}
          </button>
        </form>
      </main>
    </Protected>
  );
}
