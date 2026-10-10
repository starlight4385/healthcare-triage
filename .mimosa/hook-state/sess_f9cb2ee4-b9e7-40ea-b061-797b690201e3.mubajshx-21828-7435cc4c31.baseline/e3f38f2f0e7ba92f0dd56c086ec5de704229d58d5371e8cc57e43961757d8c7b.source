import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Pin the tracing root so Next does not walk up into the home directory
  // (which it warns about, and which would trace unrelated projects).
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
