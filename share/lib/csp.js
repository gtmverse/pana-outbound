/**
 * Content-Security-Policy builder (Track 4 Phases 2–3).
 * Shared by frontend/ and share/ next.config.js and proxy/middleware.
 *
 * Keep in sync with repo-root security/csp.js (copy for Vercel share root + edge proxy).
 */

/** @param {string} apiUrl */
function apiConnectOrigins(apiUrl) {
  const origins = new Set(["'self'"]);

  const raw = (apiUrl || "http://localhost:8000/api").trim();
  if (!raw) {
    origins.add("http://localhost:8000");
    origins.add("ws://localhost:8000");
    return [...origins];
  }

  try {
    const api = new URL(raw.endsWith("/") ? raw.slice(0, -1) : raw);
    origins.add(api.origin);

    const root = new URL(raw);
    root.pathname = "/";
    origins.add(root.origin);

    const httpOrigin = root.origin;
    if (httpOrigin.startsWith("https://")) {
      origins.add(httpOrigin.replace(/^https:/, "wss:"));
    } else if (httpOrigin.startsWith("http://")) {
      origins.add(httpOrigin.replace(/^http:/, "ws:"));
    }
  } catch {
    origins.add("http://localhost:8000");
    origins.add("ws://localhost:8000");
  }

  return [...origins];
}

/** @returns {'enforce' | 'report-only' | 'both'} */
function resolveCspMode() {
  const explicit = (process.env.CSP_MODE || "").trim().toLowerCase();
  if (explicit === "enforce" || explicit === "report-only" || explicit === "both") {
    return explicit;
  }

  const enforceFlag = (process.env.CSP_ENFORCE || "").trim().toLowerCase();
  if (enforceFlag === "1" || enforceFlag === "true" || enforceFlag === "yes") {
    return "enforce";
  }
  if (enforceFlag === "0" || enforceFlag === "false" || enforceFlag === "no") {
    return "report-only";
  }

  // Phase 3 default: enforce in production builds, report-only in local dev.
  return process.env.NODE_ENV === "production" ? "enforce" : "report-only";
}

/**
 * @param {{
 *   frameAncestors?: string;
 *   includeStripeCheckout?: boolean;
 *   nonce?: string | null;
 * }} [opts]
 */
function buildCspPolicy(opts = {}) {
  const {
    frameAncestors = "'self'",
    includeStripeCheckout = true,
    nonce = null,
  } = opts;

  const connectSrc = [
    ...apiConnectOrigins(process.env.NEXT_PUBLIC_API_URL),
    "https://*.amazonaws.com",
    "https://*.supabase.co",
    "https://*.sentry.io",
    "https://*.ingest.sentry.io",
    "https://*.ingest.us.sentry.io",
  ];

  const scriptSrc = ["'self'"];
  if (nonce) {
    scriptSrc.push(`'nonce-${nonce}'`, "'strict-dynamic'");
  } else {
    scriptSrc.push("'unsafe-inline'");
  }
  if (process.env.NODE_ENV === "development") {
    scriptSrc.push("'unsafe-eval'");
  }

  if (includeStripeCheckout) {
    connectSrc.push("https://api.stripe.com", "https://checkout.stripe.com");
    scriptSrc.push("https://js.stripe.com");
  }

  // Razorpay Checkout for event tickets (INR).
  connectSrc.push("https://api.razorpay.com", "https://lumberjack.razorpay.com");
  scriptSrc.push("https://checkout.razorpay.com");

  const styleSrc = ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"];
  if (nonce) {
    styleSrc.push(`'nonce-${nonce}'`);
  }

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    `style-src ${styleSrc.join(" ")}`,
    "font-src 'self' data: https://fonts.gstatic.com",
    [
      "img-src 'self' data: blob:",
      "https://*.amazonaws.com",
      "https://*.supabase.co",
      "https://logo.clearbit.com",
      "https://api.dicebear.com",
      "https:",
    ].join(" "),
    `connect-src ${connectSrc.join(" ")}`,
    "frame-src 'self' https://accounts.google.com https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com https://api.razorpay.com https://checkout.razorpay.com",
    `frame-ancestors ${frameAncestors}`,
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self' https://checkout.stripe.com https://hooks.stripe.com",
    "worker-src 'self' blob:",
  ];

  if (process.env.NODE_ENV === "production") {
    directives.push("upgrade-insecure-requests");
  }

  const reportUri = (process.env.CSP_REPORT_URI || "").trim();
  if (reportUri) {
    directives.push(`report-uri ${reportUri}`);
  }

  return directives.join("; ");
}

/**
 * @param {string} [frameAncestors]
 * @param {{ nonce?: string | null }} [opts]
 */
function cspHeaders(frameAncestors = "'self'", opts = {}) {
  const value = buildCspPolicy({ frameAncestors, nonce: opts.nonce ?? null });
  const mode = resolveCspMode();
  const headers = [];

  if (mode === "enforce" || mode === "both") {
    headers.push({ key: "Content-Security-Policy", value });
  }
  if (mode === "report-only" || mode === "both") {
    headers.push({ key: "Content-Security-Policy-Report-Only", value });
  }

  return headers;
}

/** @deprecated Use cspHeaders() */
function buildCspReportOnly(opts = {}) {
  return buildCspPolicy(opts);
}

/** @deprecated Use cspHeaders()[0] */
function cspReportOnlyHeader(frameAncestors = "'self'") {
  const headers = cspHeaders(frameAncestors);
  return (
    headers.find((h) => h.key === "Content-Security-Policy-Report-Only") ||
    headers[0] || { key: "Content-Security-Policy-Report-Only", value: buildCspPolicy({ frameAncestors }) }
  );
}

function hstsHeaderValue() {
  const preload =
    (process.env.HSTS_PRELOAD || "").trim().toLowerCase() !== "false" &&
    (process.env.HSTS_PRELOAD || "").trim() !== "0";
  const base = "max-age=63072000; includeSubDomains";
  return preload ? `${base}; preload` : base;
}

function staticAssetCorpHeader() {
  return { key: "Cross-Origin-Resource-Policy", value: "same-origin" };
}

module.exports = {
  apiConnectOrigins,
  buildCspPolicy,
  buildCspReportOnly,
  cspHeaders,
  cspReportOnlyHeader,
  resolveCspMode,
  hstsHeaderValue,
  staticAssetCorpHeader,
};
