import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  typedRoutes: true,
  devIndicators: false, // the badge covers the tabs; errors still show
  // No signal in the kitchen or the shop: a tapped link waits and tries again instead of ending on an error page.
  experimental: { useOffline: true },
  // Local sign-in uses this address; without it `next dev` blocks live reload there.
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
