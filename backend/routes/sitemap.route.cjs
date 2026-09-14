const express = require('express');
const prisma = require('../lib/prisma.cjs');
const sitePages = require('../config/sitePages.cjs');
const { origin } = require('../lib/startupConfig.cjs');
const { deadline } = require('../lib/deadline.cjs');
const logger = require('../lib/logger.cjs');
const escapeXml = value => String(value).replace(/[<>&"']/g, c => ({ '<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&apos;' })[c]);
function renderSitemap(site, posts) {
  const entries = [...new Set([...sitePages, '/portfolio', '/privacy-policy', '/terms-of-service', '/cookie-policy'])]
    .map(page => `<url><loc>${escapeXml(site + page)}</loc></url>`);
  for (const post of posts) entries.push(`<url><loc>${escapeXml(`${site}/blog/${encodeURIComponent(post.slug)}`)}</loc><lastmod>${post.updatedAt.toISOString()}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('')}</urlset>`;
}
const router = express.Router();
router.get('/sitemap.xml', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const site = origin(process.env, 'FRONTEND_URL', process.env.NODE_ENV === 'production');
    const posts = await deadline(() => prisma.blogPost.findMany({ select: { slug: true, updatedAt: true }, orderBy: { updatedAt: 'desc' } }), 2000);
    res.type('application/xml').send(renderSitemap(site, posts));
  } catch {
    logger.warn('Sitemap unavailable', { operation: 'sitemap' });
    res.status(503).send('Sitemap temporarily unavailable');
  }
});
module.exports = router;
module.exports.renderSitemap = renderSitemap;
module.exports.escapeXml = escapeXml;
