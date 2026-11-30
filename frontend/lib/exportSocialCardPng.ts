import html2canvas from "html2canvas";

import { preloadCompositionAssets } from "@/components/social-cards/engine/preloadAssets";
import { EXPORT_SIZES, type SocialCardExportSize } from "@/lib/social-cards/types";

export function getExportDimensions(size: SocialCardExportSize) {
  return EXPORT_SIZES.find((s) => s.value === size) ?? EXPORT_SIZES[0];
}

/** html2canvas only — html-to-image hits cssRules SecurityError on Next.js global CSS. */
async function captureNode(
  node: HTMLElement,
  w: number,
  h: number,
  backgroundColor: string,
): Promise<string> {
  const canvas = await html2canvas(node, {
    width: w,
    height: h,
    scale: 2,
    useCORS: true,
    allowTaint: true,
    logging: false,
    backgroundColor,
    imageTimeout: 15_000,
    onclone: (_doc, clonedNode) => {
      const el = clonedNode as HTMLElement;
      el.style.transform = "none";
      el.style.transformOrigin = "top left";
      // Drop cross-origin stylesheets that can break canvas capture.
      _doc.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
        try {
          const sheet = (link as HTMLLinkElement).sheet;
          if (!sheet?.cssRules) link.remove();
        } catch {
          link.remove();
        }
      });
    },
  });
  return canvas.toDataURL("image/png");
}

export async function exportSocialCardPng(
  node: HTMLElement,
  filename: string,
  size: SocialCardExportSize,
  variant: "dark" | "light" = "dark",
): Promise<void> {
  const { w, h } = getExportDimensions(size);
  const backgroundColor = variant === "light" ? "#ffffff" : "#0f172a";

  await preloadCompositionAssets(node);
  // Let BgPhotoFullBleed probe + paint complete on the off-screen export tree.
  await new Promise((r) => setTimeout(r, 200));
  await preloadCompositionAssets(node);
  await new Promise<void>((r) =>
    requestAnimationFrame(() => requestAnimationFrame(() => r())),
  );

  const dataUrl = await captureNode(node, w, h, backgroundColor);
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
