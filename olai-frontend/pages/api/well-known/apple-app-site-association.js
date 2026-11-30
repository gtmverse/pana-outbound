import { getIosAppSiteAssociation } from "@/lib/wellKnown/iosAppSiteAssociation";

/**
 * iOS Universal Links — Apple App Site Association (AASA).
 * Served at /.well-known/apple-app-site-association via next.config.js rewrite.
 * Public; no authentication required.
 */
export default function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", ["GET"]);
    return res.status(405).end();
  }

  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");

  return res.status(200).json(getIosAppSiteAssociation());
}
