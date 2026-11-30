import { useEffect, useState } from "react";
import { withQrSource } from "@/lib/publicCardTracking";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { defaultCardBrandName, resolveCardLogo, type CardBrandSegment } from "@/lib/cardBrandLogo";
import { logoForBanner } from "../color-palettes";
import { JSON_CARD_DOCS, resolveFills, type CardDoc } from "../templates/JsonCardTemplate";
import { CONVERTED_CARD_DESIGNS } from "../templates/editable-business-cards/converted";
import type { BusinessCard } from "../types";
import CardDesignEditor from "./CardDesignEditor";

/** Layered starting point for a layout: a Canvas design or a converted hand-coded card. */
export function baseDesignFor(layoutId: string): CardDoc | undefined {
  return JSON_CARD_DOCS[layoutId] || CONVERTED_CARD_DESIGNS[layoutId];
}

/**
 * Shows the member's own details in the editor instead of the design's sample person.
 * Bound layers are refilled on every render, so writing them into the design is harmless.
 */
/** The member's QR as an image, so the editor shows the real code (the live card draws it itself). */
async function qrImage(value: string): Promise<string> {
  if (!value) return "";
  try {
    const { default: QRCodeStyling } = await import("qr-code-styling");
    const qr = new QRCodeStyling({ width: 400, height: 400, data: value, margin: 8, type: "canvas" });
    const blob = (await qr.getRawData("png")) as Blob | null;
    if (!blob) return "";
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

function withMemberDetails(doc: CardDoc, form?: BusinessCard, qrValue = "", qrSrc = ""): CardDoc {
  if (!form) return doc;
  const fills = resolveFills(doc, { form, qrValue });
  // With a logo, the live card hides the brand name and lets the logo use its width; mirror that here.
  const mark = doc.layers.find((l) => l.name === "Brand Mark");
  const brand = doc.layers.find((l) => l.name === "Brand");
  const logoShown = Boolean(mark && typeof fills.get(mark.id)?.src === "string");
  const surface = doc.brand_theme?.palette?.card_surface || "#ffffff";
  return {
    ...doc,
    layers: doc.layers
      .filter((layer) => !(logoShown && layer === brand))
      .map((layer) => {
      const fill = fills.get(layer.id);
      if (layer === mark && logoShown && fill?.src && layer.asset) {
        const width = brand ? Math.max(layer.layout.width, Math.min(420, brand.layout.x + brand.layout.width - layer.layout.x)) : layer.layout.width;
        return { ...layer, layout: { ...layer.layout, width }, asset: { ...layer.asset, source: logoForBanner(fill.src, surface) } };
      }
      if (!fill) return layer;
      // Details the member hasn't filled in show as a faded slot name, not the sample person's data.
      if (fill.text === null && (layer.type === "text" || layer.type === "button_group")) {
        const key = layer.type === "text" ? "content" : "label";
        // Typed social slots keep their sample text as the hint; other slots show their name.
        const hint = layer.name.startsWith("Social:") ? layer.styling[key] : layer.name;
        return { ...layer, styling: { ...layer.styling, [key]: hint, _empty: true } };
      }
      if (layer.type === "text" && typeof fill.text === "string") {
        return { ...layer, styling: { ...layer.styling, content: fill.text } };
      }
      if (layer.type === "button_group" && typeof fill.text === "string") {
        return { ...layer, styling: { ...layer.styling, label: fill.text } };
      }
      if (layer.name === "Contact QR Code" && qrSrc && layer.asset) {
        return { ...layer, asset: { ...layer.asset, source: qrSrc } };
      }
      if (layer.type === "image" && typeof fill.src === "string" && layer.asset) {
        return { ...layer, asset: { ...layer.asset, source: fill.src } };
      }
      return layer;
    }),
  };
}

/** Fabric designer for one card, in place (`inline`) or full screen. Loaded on demand. */
export default function CardDesignDialog({
  layoutId,
  design,
  form,
  qrValue,
  inline = false,
  onApply,
  onClose,
}: {
  layoutId: string;
  design?: CardDoc | null;
  form?: BusinessCard;
  qrValue?: string;
  inline?: boolean;
  onApply: (doc: CardDoc) => void;
  onClose: () => void;
}) {
  // Same branding as the card preview: the product logo and name when the member has none.
  const { data: me } = useSWR("user-profile", null);
  const segment: CardBrandSegment = me ? getPlanSegmentFromMe(me) : "team";
  const [initial, setInitial] = useState<CardDoc | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    const base = design?.layers?.length ? design : baseDesignFor(layoutId);
    if (!base) {
      setInitial(null);
      return;
    }
    const branded = form
      ? {
          ...form,
          company_logo: resolveCardLogo(form.company_logo, segment),
          company_name: form.company_name?.trim() || defaultCardBrandName(segment),
        }
      : form;
    void qrImage(withQrSource(qrValue || "")).then((qrSrc) => {
      if (!cancelled) setInitial(withMemberDetails(structuredClone(base), branded, qrValue, qrSrc));
    });
    return () => {
      cancelled = true;
    };
    // The designer starts from one snapshot; later prop changes don't reset the canvas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const body = initial === undefined ? (
    <div className="m-auto text-sm text-muted-foreground">Loading designer…</div>
  ) : initial ? (
    <CardDesignEditor initialDoc={initial} onSave={onApply} onCancel={onClose} />
  ) : (
    <div className="m-auto text-center text-sm text-muted-foreground">
      This template has no editable design yet.
      <button type="button" className="ml-2 underline" onClick={onClose}>Close</button>
    </div>
  );
  if (inline) return <div className="flex min-h-0 w-full flex-1 flex-col bg-background">{body}</div>;
  return createPortal(<div className="fixed inset-0 z-[100] flex flex-col bg-background">{body}</div>, document.body);
}
