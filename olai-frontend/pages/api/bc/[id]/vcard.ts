import type { NextApiRequest, NextApiResponse } from "next";
import { buildVCardString, type VCardLike } from "@/lib/downloadVCard";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", ["GET"]);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const { id } = req.query;
  if (!id || typeof id !== "string") {
    return res.status(400).json({ error: "Missing card identifier" });
  }

  const baseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

  try {
    const backendRes = await fetch(`${baseUrl}/public/business-cards/${encodeURIComponent(id)}/`, {
      headers: { Accept: "application/json" },
    });

    if (!backendRes.ok) {
      return res.status(backendRes.status).json({ error: "Card not found" });
    }

    const card = (await backendRes.json()) as VCardLike;
    const vcardString = buildVCardString(card);
    const rawName = (card.full_name || "contact").trim();
    const safeName = rawName.replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_-]/g, "") || "contact";

    res.setHeader("Content-Type", "text/vcard; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.vcf"`);
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    return res.status(200).send(vcardString);
  } catch (err: any) {
    console.error("Failed to generate vCard:", err);
    return res.status(500).json({ error: "Failed to generate contact card" });
  }
}
