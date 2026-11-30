import { NextResponse } from "next/server";
import { getIosAppSiteAssociation } from "@/lib/wellKnown/iosAppSiteAssociation";

/**
 * iOS Universal Links — Apple App Site Association (AASA).
 * Served at /.well-known/apple-app-site-association via next.config.js rewrite.
 */
export async function GET() {
  return NextResponse.json(getIosAppSiteAssociation(), {
    headers: {
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
