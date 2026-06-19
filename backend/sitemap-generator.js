const { SitemapStream, streamToPromise } = require("sitemap");
const fs = require("fs");
const path = require("path");

const routes = [
  { url: "/", changefreq: "monthly", priority: 1.0 },
  { url: "/blog", changefreq: "weekly", priority: 0.9 },
  { url: "/portfolio", changefreq: "monthly", priority: 0.8 },
  { url: "/privacy-policy", changefreq: "yearly", priority: 0.1 },
  { url: "/terms-of-service", changefreq: "yearly", priority: 0.1 },
  { url: "/cookie-policy", changefreq: "yearly", priority: 0.1 },
  { url: "/services/catering", changefreq: "yearly", priority: 0.1 },
  { url: "/services/dentalcare", changefreq: "yearly", priority: 0.1 },
  { url: "/services/fitnesstraininggyms", changefreq: "yearly", priority: 0.1 },
  { url: "/services/hvacplumbingelectricalcleaning", changefreq: "yearly", priority: 0.1 },
  { url: "/services/landscaping", changefreq: "yearly", priority: 0.1 },
  { url: "/services/lawfirms", changefreq: "yearly", priority: 0.1 },
  { url: "/services/marketing", changefreq: "yearly", priority: 0.1 },
  { url: "/services/onlinecoaching", changefreq: "yearly", priority: 0.1 },
  { url: "/services/petcare", changefreq: "yearly", priority: 0.1 },
];

async function generateSitemap() {
  const sitemap = new SitemapStream({
    hostname: "https://ultrawaveinteractive.com",
  });

  routes.forEach((route) => sitemap.write(route));
  sitemap.end();

  const sitemapXml = (await streamToPromise(sitemap)).toString();

  const outputPath = path.join(
    __dirname,
    "frontend",
    "public",
    "sitemap.xml"
  );

  fs.mkdirSync(path.dirname(outputPath), {
    recursive: true,
  });

  fs.writeFileSync(outputPath, sitemapXml);

  console.log(`Sitemap generated successfully: ${outputPath}`);
}

generateSitemap().catch((err) => {
  console.error("Error generating sitemap:", err);
});