"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./DeleteBlogPostConfirm.module.css";

export default function DeleteBlogPostConfirm(params) {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [post, setPost] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadPost() {
      try {
        const response = await fetch(`/api/blog/id/${params.id}`, {
          credentials: "include",
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load blog post.");
        }

        setPost(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    loadPost();
  }, [params.id]);

  async function handleDelete() {
    if (deleting) {
      return;
    }

    setDeleting(true);
    setError("");

    try {
      const response = await fetch(`/api/blog/${params.id}`, {
        method: "DELETE",
        credentials: "include",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Delete failed.");
      }

      alert("Blog post deleted successfully.");

      router.push("/admin/blog");
    } catch (err) {
      setError(err.message);
      setDeleting(false);
    }
  }

  if (loading) {
    return <p>Loading...</p>;
  }

  if (error && !post) {
    return <p>{error}</p>;
  }

  return (
    <>
      <p>Are you sure you want to permanently delete this blog post?</p>

      <h2>{post.title}</h2>

      <p><strong>Slug:</strong> {post.slug}</p>

      <p
        className={styles.warningText}
      >
        This action cannot be undone.
      </p>

      {error && (
        <p
          className={styles.warningText}
        >
          {error}
        </p>
      )}

      <button
        onClick={handleDelete}
        disabled={deleting}
      >
        {deleting ? "Deleting..." : "Delete Blog Post"}
      </button>

      <button
        onClick={() => router.back()}
        disabled={deleting}
      >
        Cancel
      </button>
    </>
  );
}