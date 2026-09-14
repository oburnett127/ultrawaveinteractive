import { validateFrontendConfig } from '../../lib/productionConfig.cjs';
export const dynamic = 'force-dynamic';
export async function GET() {
  const { backendOrigin } = validateFrontendConfig();
  try {
    const response = await fetch(`${backendOrigin}/sitemap.xml`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('Sitemap unavailable');
    return new Response(await response.text(), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Sitemap temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
