// app/blog/create/page.jsx

"use client";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions.js";
import CreatePostClient from "./CreatePostClient";

export default async function CreatePostPage() {
  const session = await getServerSession(authOptions);

  return (
    <Protected>
      <CreatePostClient />
    </Protected>    
  );
}
