const { backendOrigin } = require('./lib/productionConfig.cjs').validateFrontendConfig();
/** @type {import('next').NextConfig} */
const withBundleAnalyzer = require("@next/bundle-analyzer")({
  enabled: process.env.ANALYZE === "true",
});

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: require('./lib/securityHeaders.cjs').securityHeaders() }];
  },

  images: {
    unoptimized: true,
  },

  output: "standalone",

  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backendOrigin}/api/:path*`,
      },
    ];
  }
};

module.exports = withBundleAnalyzer(nextConfig);