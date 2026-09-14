"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./CreatePost.module.css";

export default function EditBlogPostForm({ id }) {
  return id ? <PostEditor key={id} id={id} /> : <p role="alert">The blog post ID is missing.</p>;
}

function PostEditor({ id }) {
  const router = useRouter();

  const [version, setVersion] = useState(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [message, setMessage] = useState("");
  const [loadingPost, setLoadingPost] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    async function loadPost() {

      try {
        const res = await fetch(`/api/blog/id/${encodeURIComponent(id)}`, {
          method: "GET",
          credentials: "include",
        });

        let data;

        try {
          data = await res.json();
        } catch (err) {
          console.error("Could not parse blog post response:", err);
          setMessage("Invalid response while loading the blog post.");
          return;
        }

        if (!res.ok) {
          setMessage(
            data?.message ||
              data?.error ||
              `Unable to load blog post (${res.status}).`
          );

          return;
        }

        const post = data?.post ?? data;

        if (!post?.title || typeof post.content !== "string") {
          console.error("Unexpected blog post response:", data);
          setMessage("The server returned an unexpected blog post response.");
          return;
        }

        setVersion(post.version);
        setTitle(post.title);
        setContent(post.content);
      } catch (err) {
        console.error("Failed to load blog post:", err);
        setMessage("Unable to reach the server.");
      } finally {
        setLoadingPost(false);
      }
    }

    loadPost();
  }, [id]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    setMessage("");

    if (!title.trim() || !content.trim()) {
      setMessage("Title and content cannot be empty.");
      return;
    }

    setSaving(true);

    try {
      const res = await fetch(`/api/blog/${encodeURIComponent(id)}`, {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          version,
          title: title.trim(),
          content: content.trim(),
        }),
      });

      let data;

      try {
        data = await res.json();
      } catch (err) {
        console.error("Could not parse update response:", err);

        setMessage(
          res.ok
            ? "Invalid server response."
            : `Request failed (${res.status}).`
        );

        return;
      }

      if (res.status === 429) {
        setMessage("You're submitting too fast. Please wait before retrying.");
        return;
      }

      if (!res.ok) {
        setMessage(
          data?.message ||
            data?.error ||
            `Request failed (${res.status}).`
        );

        return;
      }

      const updatedPost = data?.post ?? data;
      const updatedSlug = updatedPost?.slug;

      setMessage("Blog post updated successfully.");

      if (updatedSlug) {
        router.push(`/blog/${updatedSlug}`);
        router.refresh();
      }
    } catch (err) {
      console.error("Update blog post request failed:", err);
      setMessage("Unable to reach the server. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loadingPost) {
    return <p>Loading blog post...</p>;
  }

  return (
    <div className={styles.createPostContainer}>
      <form onSubmit={handleSubmit} noValidate>
        {message && (
          <p className={styles.message} role="status">
            {message}
          </p>
        )}

        <label htmlFor="blog-title">Title</label>

        <input
          id="blog-title"
          name="title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title"
          required
          disabled={saving}
        />

        <label htmlFor="blog-content">Content</label>

        <textarea
          id="blog-content"
          name="content"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={20}
          placeholder="Write your blog content here..."
          required
          disabled={saving}
        />

        <button type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save Changes"}
        </button>
      </form>
    </div>
  );
}