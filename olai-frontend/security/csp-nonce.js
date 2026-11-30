const { randomBytes } = require("node:crypto");
const { buildCspPolicy, resolveCspMode } = require("./csp");

function generateCspNonce() {
  return randomBytes(16).toString("base64");
}

/**
 * Apply per-request CSP with optional nonce (Phase 3).
 * @param {import('next/server').NextResponse} response
 * @param {import('next/server').NextRequest} request
 * @param {{ frameAncestors?: string; useNonce?: boolean }} [opts]
 */
function applyRequestCsp(response, request, opts = {}) {
  const useNonce =
    opts.useNonce ??
    ["1", "true", "yes"].includes(
      (process.env.CSP_USE_NONCE || "").trim().toLowerCase(),
    );

  const frameAncestors = opts.frameAncestors ?? "'self'";
  const nonce = useNonce ? generateCspNonce() : null;
  const policy = buildCspPolicy({ frameAncestors, nonce });
  const mode = resolveCspMode();

  const requestHeaders = new Headers(request.headers);
  if (nonce) {
    requestHeaders.set("x-nonce", nonce);
    response.headers.set("x-nonce", nonce);
  }

  if (mode === "enforce" || mode === "both") {
    response.headers.set("Content-Security-Policy", policy);
  }
  if (mode === "report-only" || mode === "both") {
    response.headers.set("Content-Security-Policy-Report-Only", policy);
  }

  return response;
}

module.exports = { generateCspNonce, applyRequestCsp };
