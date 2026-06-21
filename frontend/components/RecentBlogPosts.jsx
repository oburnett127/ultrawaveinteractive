// components/RecentBlogPosts.jsx

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function RecentBlogPosts() {
  const [posts, setPosts] = useState([]);

  useEffect(() => {
    async function loadPosts() {
      try {
        const res = await fetch("/api/blog/list?limit=7");
        const data = await res.json();

        setPosts(data.posts || []);
      } catch (err) {
        console.error(err);
      }
    }

    loadPosts();
  }, []);

  return (
    <section>
      <h2>Recent Blog Posts</h2>

      <ul>
        {posts.map((post) => (
          <li key={post.id}>
            <Link href={`/blog/${post.slug}`}>
              {post.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}