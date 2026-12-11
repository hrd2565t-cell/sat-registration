import type { NextConfig } from "next";

const rawCommitSha =
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ||
  "";

const appVersion = rawCommitSha
  ? rawCommitSha.slice(0, 7)
  : process.env.NODE_ENV === "production"
    ? `build-${Date.now().toString(36)}`
    : "dev-local";

const appBuiltAt = new Date().toISOString();

const nextConfig: NextConfig = {
  /* config options here */
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_APP_BUILT_AT: appBuiltAt,
  },
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    agentUpgrade: "security",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
