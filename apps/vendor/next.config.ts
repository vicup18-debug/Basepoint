import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@sidi/ui", "@sidi/shared"],
  reactStrictMode: true,
  poweredByHeader: false,
  webpack(webpackConfig) {
    // Same as the storefront: use @sidi/shared's TypeScript source, not its CommonJS build.
    webpackConfig.resolve.alias = {
      ...webpackConfig.resolve.alias,
      "@sidi/shared$": path.resolve(__dirname, "../../packages/shared/src/index.ts"),
    };
    return webpackConfig;
  },
};

export default config;
