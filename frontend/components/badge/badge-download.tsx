"use client";

/**
 * Download badges as one PDF (one badge per page, at the chosen paper size),
 * rendered from the same PrintBadge component and design used for printing.
 */
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { toJpeg } from "html-to-image";
import type { AttendeePassInfo } from "@/lib/attendeePass";
import { buildImagePdf, dataUrlToBytes, type PdfImagePage } from "@/lib/imagePdf";
import { PrintBadge } from "./badge-print";
import { badgePrintSize, resolveBadgeDesign, type BadgeDesign } from "./badge-design";

/** ~288 dpi: sharp on paper while keeping a few hundred badges to a sane file size. */
const PIXEL_RATIO = 3;
/** Badges mounted at once; keeps the DOM small for large events. */
const BATCH = 20;
const TRANSPARENT_PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll("img"));
  return Promise.all(
    imgs.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          }),
    ),
  ).then(() => undefined);
}

const nextFrame = () => new Promise((r) => setTimeout(r, 0));

export async function downloadBadgesPdf(
  passes: AttendeePassInfo[],
  sizeId: string | null | undefined,
  design: BadgeDesign | null | undefined,
  options: { filename: string; onProgress?: (done: number, total: number) => void },
): Promise<void> {
  if (typeof window === "undefined" || !passes.length) return;
  const size = badgePrintSize(sizeId);
  const fontsHref = resolveBadgeDesign(passes[0], design).fontsHref;

  const host = document.createElement("div");
  // Off-screen but laid out, so text fitting and fonts behave as in print.
  host.style.cssText = "position:fixed;left:-100000px;top:0;pointer-events:none;";
  document.body.appendChild(host);
  const root = createRoot(host);

  const pages: PdfImagePage[] = [];
  try {
    for (let start = 0; start < passes.length; start += BATCH) {
      const batch = passes.slice(start, start + BATCH);
      flushSync(() => {
        root.render(
          <>
            {fontsHref ? <link rel="stylesheet" href={fontsHref} /> : null}
            {batch.map((pass, i) => (
              <div
                key={`${pass.badge_slug}-${start + i}`}
                data-badge-page=""
                style={{ width: size.width, height: size.height, overflow: "hidden", background: "#fff" }}
              >
                <PrintBadge pass={pass} size={size} design={design} />
              </div>
            ))}
          </>,
        );
      });
      // Let names refit, fonts load and logos arrive before capturing.
      await new Promise((r) => setTimeout(r, 80));
      await (document.fonts?.ready ?? Promise.resolve()).catch(() => {});
      await waitForImages(host);

      const nodes = Array.from(host.querySelectorAll<HTMLElement>("[data-badge-page]"));
      for (const node of nodes) {
        const dataUrl = await toJpeg(node, {
          quality: 0.92,
          pixelRatio: PIXEL_RATIO,
          backgroundColor: "#ffffff",
          imagePlaceholder: TRANSPARENT_PIXEL,
        });
        pages.push({
          jpeg: dataUrlToBytes(dataUrl),
          pixelWidth: Math.round(node.offsetWidth * PIXEL_RATIO),
          pixelHeight: Math.round(node.offsetHeight * PIXEL_RATIO),
          // CSS px are 1/96 in; PDF points are 1/72 in.
          pageWidth: node.offsetWidth * 0.75,
          pageHeight: node.offsetHeight * 0.75,
        });
        options.onProgress?.(pages.length, passes.length);
        await nextFrame();
      }
    }
  } finally {
    root.unmount();
    host.remove();
  }

  const blob = buildImagePdf(pages);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = options.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
