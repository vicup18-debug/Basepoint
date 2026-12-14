import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The design system and shared logic ship TypeScript source; Next compiles them.
  transpilePackages: ["@sidi/ui", "@sidi/shared"],
  reactStrictMode: true,
  poweredByHeader: false,
  webpack(config) {
    // Use @sidi/shared's TypeScript source rather than its CommonJS build (which is
    // for the API). In dev, Next adds Fast Refresh code to workspace packages, and
    // that code breaks inside a CommonJS file.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@sidi/shared$": path.resolve(__dirname, "../../packages/shared/src/index.ts"),
    };
    return config;
  },
};

export default nextConfig;
