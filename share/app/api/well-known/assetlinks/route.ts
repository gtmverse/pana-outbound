import { NextResponse } from "next/server";
import { getAndroidAssetLinks } from "@/lib/wellKnown/androidAssetLinks";

/**
 * Android App Links — digital asset links JSON.
 * Served at /.well-known/assetlinks.json via next.config.js rewrite.
 */
export async function GET() {
  return NextResponse.json(getAndroidAssetLinks(), {
    headers: {
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
