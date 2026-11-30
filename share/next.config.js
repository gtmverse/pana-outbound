/** @type {import('next').NextConfig} */

const {
  cspHeaders,
  hstsHeaderValue,
  staticAssetCorpHeader,
} = require("./lib/csp");

const baseSecurityHeaders = [
  { key: "X-DNS-Prefetch-Control", value: "on" },
  {
    key: "Strict-Transport-Security",
    value: hstsHeaderValue(),
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-XSS-Protection", value: "0" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

function routeHeaders(frameAncestors = "'self'") {
  return [...baseSecurityHeaders, ...cspHeaders(frameAncestors)];
}

/**
 * Embeddable public pages — no X-Frame-Options (invalid for allowlists).
 * CSP frame-ancestors is set here as a static fallback; middleware overrides
 * per-request (open * or workspace allowlist). See share/lib/embedOrigins.ts.
 */
const embedRouteHeaders = [
  ...baseSecurityHeaders,
  ...cspHeaders("*"),
];

const staticAssetHeaders = [staticAssetCorpHeader()];

const nextConfig = {
  // Dev only: let phones on the LAN load dev JS (e.g. DEV_LAN_ORIGINS=192.168.1.10).
  allowedDevOrigins: (process.env.DEV_LAN_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  reactStrictMode: true,
  poweredByHeader: false,

  typescript: {
    ignoreBuildErrors: true,
  },

  images: {
    remotePatterns: [{ protocol: "https", hostname: "**" }],
    formats: ["image/avif", "image/webp"],
  },

  async rewrites() {
    return [
      {
        source: "/.well-known/assetlinks.json",
        destination: "/api/well-known/assetlinks",
      },
      {
        source: "/.well-known/apple-app-site-association",
        destination: "/api/well-known/apple-app-site-association",
      },
    ];
  },

  async headers() {
    return [
      {
        source: "/_next/static/:path*",
        headers: staticAssetHeaders,
      },
      {
        source: "/fonts/:path*",
        headers: staticAssetHeaders,
      },
      {
        source: "/.well-known/assetlinks.json",
        headers: [{ key: "Content-Type", value: "application/json" }],
      },
      {
        source: "/.well-known/apple-app-site-association",
        headers: [{ key: "Content-Type", value: "application/json" }],
      },
      {
        source: "/embed.js",
        headers: [
          ...routeHeaders("'self'"),
          {
            key: "Cache-Control",
            value: "public, max-age=3600, stale-while-revalidate=86400",
          },
        ],
      },
      {
        source: "/:path*",
        headers: [
          ...routeHeaders("'self'"),
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      // Badge scanners: door staff check-in and exhibitor lead capture use the camera.
      // Listed after "/:path*" so this Permissions-Policy wins; same-origin only.
      {
        source: "/staff/:path*",
        headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" }],
      },
      {
        source: "/exhibitor/:path*",
        headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" }],
      },
      {
        source: "/f/:path*",
        headers: embedRouteHeaders,
      },
      {
        source: "/e/:path*",
        headers: embedRouteHeaders,
      },
      {
        source: "/bc/:path*",
        headers: embedRouteHeaders,
      },
    ];
  },
};

if (
  process.env.NODE_ENV === "production" &&
  !process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN
) {
  console.warn(
    "[share] NEXT_PUBLIC_PUBLIC_BASE_DOMAIN is unset — workspace subdomain routing will be disabled.",
  );
}

module.exports = nextConfig;
