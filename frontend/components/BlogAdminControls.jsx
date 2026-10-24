"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { currentUser } from "@/lib/accountApi.cjs";
import "./BlogAdminControls.css";

export default function BlogAdminControls({ postId }) {
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    let requestSequence = 0;

    function checkAdmin() {
      const sequence = ++requestSequence;

      Promise.resolve()
        .then(() => currentUser())
        .then(
          (user) => {
            if (!active || sequence !== requestSequence) {
              return;
            }

            // /api/auth/me only returns identities for active, valid sessions.
            setIsAdmin(user?.isAdmin === true);
          },
          () => {
            if (!active || sequence !== requestSequence) {
              return;
            }

            setIsAdmin(false);
          }
        );
    }

    function handleAuthChanged() {
      // Invalidate any previous authentication request.
      ++requestSequence;

      // Immediately hide the controls when authentication changes.
      setIsAdmin(false);

      // Verify the new authentication state.
      checkAdmin();
    }

    checkAdmin();

    window.addEventListener("auth-changed", handleAuthChanged);

    return () => {
      active = false;
      ++requestSequence;

      window.removeEventListener(
        "auth-changed",
        handleAuthChanged
      );
    };
  }, []);

  if (!isAdmin || postId == null) {
    return null;
  }

  const encodedPostId = encodeURIComponent(String(postId));

 return (
  <div className="blog-admin-controls">
    {isAdmin && (
      <>
        <Link
          href={`/admin/blog/edit/${encodedPostId}`}
          className="buttonLink"
        >
          Edit Post
        </Link>

        <Link
          href={`/admin/blog/delete/${encodedPostId}`}
          className="buttonLink"
        >
          Delete Post
        </Link>
      </>
    )}
  </div>
);
}