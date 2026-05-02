export const runtime = "nodejs";

export async function POST(req) {
  const data = await req.json();

  // const backendUrl = "/api";

  // if (!backendUrl) {
  //   throw new Error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
  // }

  const response = await fetch('api/contact',
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(data),
    }
  );

  const text = await response.text();

  return new Response(text, { status: response.status });
}
