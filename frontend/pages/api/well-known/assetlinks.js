import { getAndroidAssetLinks } from "@/lib/wellKnown/androidAssetLinks";

/**
 * Android App Links — digital asset links JSON.
 * Served at /.well-known/assetlinks.json via next.config.js rewrite.
 * Public; no authentication required.
 */
export default function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", ["GET"]);
    return res.status(405).end();
  }

  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");

  return res.status(200).json(getAndroidAssetLinks());
}
