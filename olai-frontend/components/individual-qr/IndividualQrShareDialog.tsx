import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import toast from "react-hot-toast";
import { IndividualQrPreview } from "@/components/individual-qr/IndividualQrPreview";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { renderIndividualQrPng } from "@/lib/individualQrDownload";
import { defaultDesign, type IndividualQrDesign } from "@/lib/individualQr";
import apiClient from "@/lib/apiClient";
function Brand({ children, label }: { children: ReactNode; label: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-10 w-10" aria-hidden>
      <title>{label}</title>
      {children}
    </svg>
  );
}

function WhatsAppLogo() {
  return (
    <Brand label="WhatsApp">
      <path
        fill="#25D366"
        d="M12.04 2C6.58 2 2.15 6.4 2.15 11.83c0 1.74.46 3.44 1.34 4.94L2 22l5.39-1.41a10.1 10.1 0 0 0 4.65 1.12h.01c5.46 0 9.89-4.4 9.89-9.83C21.94 6.4 17.5 2 12.04 2zm5.76 13.87c-.24.68-1.2 1.24-1.96 1.4-.52.11-1.2.2-3.49-.75-2.93-1.21-4.81-4.18-4.96-4.37-.14-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.26-.29.57-.36.76-.36.19 0 .38 0 .55.01.18.01.41-.07.64.49.24.58.81 2 .88 2.15.07.14.12.31.02.5-.09.19-.14.31-.28.48-.14.17-.29.37-.42.5-.14.14-.28.29-.12.56.16.27.71 1.17 1.52 1.9 1.05.93 1.93 1.22 2.2 1.36.27.14.43.12.59-.07.16-.19.68-.79.86-1.06.18-.27.36-.22.6-.13.24.09 1.54.73 1.8.86.27.14.44.2.51.31.07.12.07.67-.17 1.35z"
      />
    </Brand>
  );
}

function LinkedInLogo() {
  return (
    <Brand label="LinkedIn">
      <path
        fill="#0A66C2"
        d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.23 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45C23.2 24 24 23.23 24 22.27V1.73C24 .77 23.2 0 22.23 0z"
      />
    </Brand>
  );
}

function XLogo() {
  return (
    <Brand label="X">
      <path
        fill="#000"
        d="M14.23 10.16 22.98 0h-2.07l-7.59 8.82L7.25 0H.26l9.18 13.34L.26 24h2.07l8.02-9.32L16.74 24h6.99l-9.5-13.84zm-2.84 3.3-.93-1.33L3.08 1.56h3.18l5.96 8.53.93 1.33 7.75 11.09h-3.18l-6.33-9.05z"
      />
    </Brand>
  );
}

function FacebookLogo() {
  return (
    <Brand label="Facebook">
      <path
        fill="#1877F2"
        d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.09 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.69.24 2.69.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.27h3.33l-.53 3.49h-2.8V24C19.61 23.09 24 18.1 24 12.07z"
      />
    </Brand>
  );
}

function GmailLogo() {
  return (
    <svg viewBox="0 0 48 48" className="h-10 w-10" aria-hidden>
      <title>Email</title>
      <path fill="#4caf50" d="M45 16.2 40 18.95 35 23.7V40h7c1.657 0 3-1.343 3-3V16.2z" />
      <path fill="#1e88e5" d="M3 16.2 6.614 17.91 13 23.7V40H6c-1.657 0-3-1.343-3-3V16.2z" />
      <polygon fill="#e53935" points="35,11.2 24,19.45 13,11.2 12,17 13,23.7 24,31.95 35,23.7 36,17" />
      <path fill="#c62828" d="M3 12.298V16.2l10 7.5V11.2L9.876 8.859C9.132 8.301 8.228 8 7.298 8 4.924 8 3 9.924 3 12.298z" />
      <path fill="#fbc02d" d="M45 12.298V16.2l-10 7.5V11.2l3.124-2.341C38.868 8.301 39.772 8 40.702 8 43.076 8 45 9.924 45 12.298z" />
    </svg>
  );
}

function useQrPng(active: boolean, value: string, design: IndividualQrDesign) {
  const [png, setPng] = useState<Blob | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    setPng(null);
    renderIndividualQrPng(value, design)
      .then((blob) => {
        if (cancelled) return;
        setPng(blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" }));
      })
      .catch(() => {
        if (!cancelled) setPng(null);
      });
    return () => {
      cancelled = true;
    };
  }, [active, value, design]);
  return png;
}

function Channel({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl px-1 py-2 text-left hover:bg-gray-50 disabled:opacity-40"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center">{icon}</span>
      <span className="text-sm font-medium text-gray-900">{label}</span>
    </button>
  );
}

export function IndividualQrShareDialog({
  open,
  onOpenChange,
  title,
  value,
  design,
  workspaceId,
  qrUrl,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  value: string;
  design?: IndividualQrDesign | null;
  workspaceId: string;
  qrUrl?: string;
}) {
  const name = title.trim() || "QR code";
  const ready = Boolean(value.trim());
  const publicUrl = (qrUrl || "").trim();
  const art = useMemo(() => design || defaultDesign(), [design]);
  const png = useQrPng(open && ready, value, art);
  const [sharing, setSharing] = useState("");
  const pictureLink = useRef<{ blob: Blob; pageUrl: string; publicUrl: string } | null>(null);

  function copyPublicUrl() {
    if (!publicUrl) return;
    void navigator.clipboard
      .writeText(publicUrl)
      .then(() => toast.success("Link copied"))
      .catch(() => toast.error("Could not copy the link"));
  }

  function copyImage() {
    if (!png) return;
    void navigator.clipboard
      .write([new ClipboardItem({ "image/png": png })])
      .then(() => toast.success("QR image copied"))
      .catch(() => toast.error("Could not copy the QR image"));
  }

  async function shareImageBlob(source: Blob) {
    const bitmap = await createImageBitmap(source);
    const width = 1200;
    const height = 630;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return source;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    const size = Math.min(bitmap.width, bitmap.height, 560);
    ctx.drawImage(bitmap, (width - size) / 2, (height - size) / 2, size, size);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return out || source;
  }

  async function publicPicture() {
    if (!png) throw new Error("QR image is not ready");
    if (!workspaceId) throw new Error("Workspace is missing");
    const cached = pictureLink.current;
    if (cached?.blob === png) return cached;
    const form = new FormData();
    form.append("image", new File([await shareImageBlob(png)], "qr-code.png", { type: "image/png" }));
    form.append("title", name);
    const card = (await apiClient.post(
      `/v1/users/workspaces/${workspaceId}/individual-qr/share-card/`,
      form,
    )) as { pageUrl?: string };
    if (!card?.pageUrl || !/^https:\/\//i.test(card.pageUrl)) {
      throw new Error("QR image link is not public");
    }
    const next = { blob: png, pageUrl: card.pageUrl, publicUrl: "" };
    pictureLink.current = next;
    return next;
  }

  function openLink(href: string) {
    const link = document.createElement("a");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function shareTo(id: string, hrefFor: (card: { pageUrl: string; publicUrl: string }) => string) {
    if (!png || sharing) return;
    setSharing(id);
    void publicPicture()
      .then((card) => openLink(hrefFor(card)))
      .catch((error) => {
        toast.error(error instanceof Error ? error.message : "Could not share the QR image");
      })
      .finally(() => setSharing(""));
  }

  function shareText(card: { pageUrl: string }) {
    return card.pageUrl;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="border-b border-gray-100 px-6 py-4">
          <DialogTitle className="text-base font-semibold">Share QR code</DialogTitle>
        </DialogHeader>
        <div className="px-6 py-5">
          <div className="flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-3">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white">
              {ready ? <IndividualQrPreview value={value} design={art} size={56} framed={false} /> : null}
            </div>
            <p className="min-w-0 flex-1 text-sm text-gray-800">{ready ? name : "Fill in this QR code to share it"}</p>
            <button
              type="button"
              disabled={!png}
              onClick={copyImage}
              className="shrink-0 text-sm font-medium text-gray-900 disabled:opacity-40"
            >
              Copy
            </button>
          </div>

          {publicUrl ? (
            <>
              <p className="mb-1 mt-5 text-sm text-gray-400">Share URL</p>
              <div className="flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-3">
                <p className="min-w-0 flex-1 break-all text-sm text-gray-800">{publicUrl}</p>
                <button
                  type="button"
                  onClick={copyPublicUrl}
                  className="shrink-0 text-sm font-medium text-gray-900"
                >
                  Copy
                </button>
              </div>
            </>
          ) : null}

          <p className="mb-1 mt-5 text-sm text-gray-400">Share via</p>
          <Channel
            label="WhatsApp"
            disabled={!png || Boolean(sharing)}
            icon={<WhatsAppLogo />}
            onClick={() => shareTo("whatsapp", (card) => `https://wa.me/?text=${encodeURIComponent(shareText(card))}`)}
          />
          <Channel
            label="LinkedIn"
            disabled={!png || Boolean(sharing)}
            icon={<LinkedInLogo />}
            onClick={() =>
              shareTo(
                "linkedin",
                (card) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(card.pageUrl)}`,
              )
            }
          />
          <Channel
            label="X"
            disabled={!png || Boolean(sharing)}
            icon={<XLogo />}
            onClick={() =>
              shareTo("x", (card) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(card.pageUrl)}`)
            }
          />
          <Channel
            label="Facebook"
            disabled={!png || Boolean(sharing)}
            icon={<FacebookLogo />}
            onClick={() =>
              shareTo(
                "facebook",
                (card) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(card.pageUrl)}`,
              )
            }
          />
          <Channel
            label="Email"
            disabled={!png || Boolean(sharing)}
            icon={<GmailLogo />}
            onClick={() =>
              shareTo(
                "email",
                (card) =>
                  `mailto:?subject=${encodeURIComponent(name)}&body=${encodeURIComponent(shareText(card))}`,
              )
            }
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
