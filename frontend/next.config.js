/** @type {import('next').NextConfig} */

const path = require("path");

const {
  cspHeaders,
  hstsHeaderValue,
  staticAssetCorpHeader,
} = require("./security/csp");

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
    value: "camera=(), microphone=(self), geolocation=()",
  },
];

function routeHeaders(frameAncestors = "'self'", permissionsPolicy) {
  const baseWithoutPolicy = permissionsPolicy
    ? baseSecurityHeaders.filter((h) => h.key !== "Permissions-Policy")
    : baseSecurityHeaders;
  const headers = [...baseWithoutPolicy, ...cspHeaders(frameAncestors)];
  if (permissionsPolicy) {
    headers.push({ key: "Permissions-Policy", value: permissionsPolicy });
  }
  return headers;
}

const embedFrameHeaders = [
  ...baseSecurityHeaders,
  ...cspHeaders("'self' https:"),
];

const staticAssetHeaders = [staticAssetCorpHeader()];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Required for PostHog reverse-proxy trailing-slash API requests
  skipTrailingSlashRedirect: true,
  outputFileTracingRoot: __dirname,
  turbopack: {
    root: __dirname,
  },

  transpilePackages: [
    "@tiptap/react",
    "@tiptap/pm",
    "@tiptap/starter-kit",
    "@tiptap/extension-link",
    "@tiptap/extension-placeholder",
    "@tiptap/core",
  ],

  typescript: {
    ignoreBuildErrors: true,
  },

  env: {},

  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.amazonaws.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "**.supabase.co",
        pathname: "/**",
      },
    ],
  },

  async rewrites() {
    const posthogHost =
      process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
    const posthogAssetsHost = posthogHost.includes("eu.")
      ? "https://eu-assets.i.posthog.com"
      : "https://us-assets.i.posthog.com";

    return [
      {
        source: "/api/v1/integrations/teams/callback/",
        destination: "/auth/oauth/teams-callback",
      },
      {
        source: "/api/v1/integrations/teams/callback",
        destination: "/auth/oauth/teams-callback",
      },
      {
        source: "/.well-known/assetlinks.json",
        destination: "/api/well-known/assetlinks",
      },
      {
        source: "/.well-known/apple-app-site-association",
        destination: "/api/well-known/apple-app-site-association",
      },
      {
        source: "/ingest/static/:path*",
        destination: `${posthogAssetsHost}/static/:path*`,
      },
      {
        source: "/ingest/array/:path*",
        destination: `${posthogAssetsHost}/array/:path*`,
      },
      {
        source: "/ingest/:path*",
        destination: `${posthogHost}/:path*`,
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
        source: "/f/:path*",
        headers: embedFrameHeaders,
      },
      {
        source: "/bc/:path*",
        headers: embedFrameHeaders,
      },
      {
        source: "/events/:path*",
        headers: [
          ...routeHeaders(
            "'self'",
            "camera=(self), microphone=(self), geolocation=()",
          ),
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          ...routeHeaders("'self'"),
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      // AI Notetaker records from the microphone. Must stay after "/:path*": for the same
      // header key the last matching rule wins, so every other page keeps microphone=().
      {
        source: "/events/:workspaceId/ai-notetaker",
        headers: [
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=()",
          },
        ],
      },
    ];
  },

  async redirects() {
    return [
      {
        source: "/:workspaceId/events",
        destination: "/events/:workspaceId/events",
        permanent: false,
      },
      {
        source: "/:workspaceId/events/:path*",
        destination: "/events/:workspaceId/:path*",
        permanent: false,
      },
      {
        source: "/settings/business-cards",
        destination: "/business-cards",
        permanent: true,
      },
      {
        source: "/settings/business-cards/editor",
        destination: "/business-cards/editor",
        permanent: true,
      },
      {
        source: "/settings/teams",
        destination: "/settings/team",
        permanent: true,
      },
    ];
  },
};

if (
  process.env.NODE_ENV === "production" &&
  !process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN
) {
  console.warn(
    "[config] NEXT_PUBLIC_PUBLIC_BASE_DOMAIN is unset — workspace subdomain share URLs will fall back to window.location.origin.",
  );
}

const withBundleAnalyzer = require("@next/bundle-analyzer")({
  enabled: process.env.ANALYZE === "true",
});

module.exports = withBundleAnalyzer(nextConfig);
