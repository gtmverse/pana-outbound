import { fetchPublicBusinessCard } from "@/lib/api.server";
import {
  buildVCardString,
  vCardFilename,
  type VCardLike,
} from "@/lib/downloadVCard";

export const dynamic = "force-dynamic";

/**
 * Serves the card as a real text/vcard response. iOS Safari ignores
 * `<a download>` on data:/blob: URLs, but navigating to this endpoint opens
 * the native "Create New Contact" sheet.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const result = await fetchPublicBusinessCard(id);
  if (!result.ok) {
    return new Response("Card not found", {
      status: result.reason === "not_found" ? 404 : 502,
    });
  }

  const card = result.data as VCardLike;
  return new Response(buildVCardString(card), {
    headers: {
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": `inline; filename="${vCardFilename(card)}.vcf"`,
      "Cache-Control": "no-store",
    },
  });
}
