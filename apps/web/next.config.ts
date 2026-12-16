import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: { position: "bottom-right" },
  // Up to 6 pasted images of 5 MB each in one message.
  experimental: { serverActions: { bodySizeLimit: "32mb" } },
  partialPrefetching: true,
  transpilePackages: ["@aos/core"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
