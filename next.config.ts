import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";

// Production STEP URLs point at GitHub LFS media pinned to the deployed commit.
function deployedCommit() {
  const explicit = process.env.STEP_PARTS_GITHUB_REF?.trim() || process.env.WORKERS_CI_COMMIT_SHA?.trim();
  if (explicit) {
    return explicit;
  }

  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

const corsHeaders = [
  {
    key: "Access-Control-Allow-Origin",
    value: "*",
  },
  {
    key: "Access-Control-Allow-Methods",
    value: "GET, POST, OPTIONS",
  },
  {
    key: "Access-Control-Allow-Headers",
    value: "Accept, Content-Type",
  },
  {
    key: "Access-Control-Expose-Headers",
    value: "Content-Disposition, Content-Length, ETag, Last-Modified, Location",
  },
  {
    key: "Access-Control-Max-Age",
    value: "86400",
  },
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  env: {
    STEP_PARTS_GITHUB_REF: deployedCommit(),
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "step.parts" }],
        destination: "https://www.step.parts/:path*",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/v1/:path*",
        headers: corsHeaders,
      },
      {
        source: "/catalog/:path*",
        headers: corsHeaders,
      },
      {
        source: "/llms.txt",
        headers: corsHeaders,
      },
      {
        source: "/step/:path*",
        headers: corsHeaders,
      },
    ];
  },
};

export default nextConfig;
