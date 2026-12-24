import type { NextConfig } from "next";

/** Hosts that may serve optimized images: the logo bucket (any S3 host in the configured region) and its CDN base. */
function imageRemotePatterns(): NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> {
  const patterns: NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> = [
    { protocol: "https", hostname: "*.s3.amazonaws.com" },
  ];
  const region = process.env.AWS_REGION;
  if (region) patterns.push({ protocol: "https", hostname: `*.s3.${region}.amazonaws.com` });
  const publicBase = process.env.S3_PUBLIC_BASE_URL;
  if (publicBase) {
    const url = new URL(publicBase);
    patterns.push({ protocol: "https", hostname: url.hostname, pathname: "/**" });
  }
  return patterns;
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Self-contained server bundle for the Docker image (see Dockerfile).
  output: process.env.BUILD_STANDALONE === "true" ? "standalone" : undefined,
  // Pin tracing to this project (a lockfile in a parent directory confuses inference).
  outputFileTracingRoot: process.cwd(),
  transpilePackages: ["swagger-ui-react"],
  // Gzip responses in the app (DigitalOcean's edge adds Brotli on top for cacheable assets).
  compress: true,
  productionBrowserSourceMaps: false,
  // Native/Node-only packages stay out of the server bundle (faster builds, smaller output).
  serverExternalPackages: ["@prisma/client", "prisma"],
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    deviceSizes: [360, 640, 828, 1080, 1200],
    imageSizes: [48, 96, 160, 256],
    remotePatterns: imageRemotePatterns(),
  },
  experimental: {
    // Import only the icons / helpers that are used instead of whole barrel files.
    optimizePackageImports: [
      "@fortawesome/free-solid-svg-icons",
      "@fortawesome/react-fontawesome",
      "jose",
    ],
    webpackMemoryOptimizations: true,
  },
  async rewrites() {
    return [
      { source: "/v1/:path*", destination: "/api/v1/:path*" },
      { source: "/.well-known/jwks.json", destination: "/api/v1/jwks" },
    ];
  },
  async headers() {
    return [
      {
        source: "/brand/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      {
        // Tokens, leases and user data must never be stored by a cache.
        source: "/api/v1/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
          },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
        ],
      },
    ];
  },
};

export default nextConfig;
