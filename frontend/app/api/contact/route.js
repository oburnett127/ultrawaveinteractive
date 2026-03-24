export const runtime = "nodejs";

export async function POST(req) {
  // logger.error("🔥 FRONTEND /api/contact route HIT");

  // logger.error(
  //   "🔍 BACKEND_INTERNAL_URL =",
  //   process.env.BACKEND_INTERNAL_URL
  // );

  const data = await req.json();

  const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  if (!backendUrl) {
    throw new Error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
  }

  const response = await fetch(`${backendUrl}/contact`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(data),
    }
  );

  //logger.error("🔁 Backend response status:", response.status);

  const text = await response.text();
  //logger.error("🔁 Backend raw response:", text);

  return new Response(text, { status: response.status });
}
