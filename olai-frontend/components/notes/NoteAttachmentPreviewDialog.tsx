import { useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Download, ExternalLink, FileText, Image as ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NoteAttachment } from "@/components/notes/ChatNotesPanel";

function formatSize(bytes?: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getExtension(fileName?: string) {
  if (!fileName) return "";
  const parts = fileName.split(".");
  return parts.length > 1 ? parts.pop()!.toLowerCase() : "";
}

function classifyAttachment(att: NoteAttachment | null) {
  if (!att) return "other" as const;
  const mime = (att.mime_type || "").toLowerCase();
  const ext = getExtension(att.file_name);
  const type = (att.type || "").toLowerCase();

  if (type === "image" || mime.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "svg", "jfif"].includes(ext)) {
    return "image" as const;
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return "pdf" as const;
  }
  if (
    mime.includes("word") ||
    mime.includes("officedocument.wordprocessingml") ||
    ["doc", "docx"].includes(ext)
  ) {
    return "docx" as const;
  }
  return "other" as const;
}

async function downloadAttachment(att: NoteAttachment) {
  const url = att.url;
  if (!url) return;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("download failed");
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = att.file_name || "download";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
  } catch {
    // Fallback: open in new tab if CORS blocks blob download
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

interface NoteAttachmentPreviewDialogProps {
  open: boolean;
  attachment: NoteAttachment | null;
  onOpenChange: (open: boolean) => void;
}

export default function NoteAttachmentPreviewDialog({
  open,
  attachment,
  onOpenChange,
}: NoteAttachmentPreviewDialogProps) {
  const kind = useMemo(() => classifyAttachment(attachment), [attachment]);
  const url = attachment?.url || "";

  const officeViewerUrl =
    kind === "docx" && url
      ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`
      : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-[min(920px,94vw)] max-w-4xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="space-y-0 border-b border-gray-100 px-4 py-3 pr-12 text-left">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600">
              {kind === "image" ? (
                <ImageIcon className="h-4 w-4" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-sm font-semibold text-gray-900">
                {attachment?.file_name || "Attachment"}
              </DialogTitle>
              <p className="mt-0.5 text-xs text-gray-400">
                {[
                  kind === "image"
                    ? "Image"
                    : kind === "pdf"
                      ? "PDF"
                      : kind === "docx"
                        ? "Word document"
                        : "File",
                  formatSize(attachment?.file_size),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => attachment && void downloadAttachment(attachment)}
                disabled={!url}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium",
                  url
                    ? "bg-gray-900 text-white hover:bg-gray-800"
                    : "bg-gray-100 text-gray-400",
                )}
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-[320px] flex-1 overflow-auto bg-gray-50">
          {!url ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 px-6 text-center">
              <FileText className="h-10 w-10 text-gray-300" />
              <p className="text-sm text-gray-500">Preview unavailable for this file.</p>
            </div>
          ) : kind === "image" ? (
            <div className="flex min-h-[320px] items-center justify-center p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={attachment?.file_name || "Attachment preview"}
                className="max-h-[70vh] max-w-full rounded-lg object-contain shadow-sm"
              />
            </div>
          ) : kind === "pdf" ? (
            <iframe
              title={attachment?.file_name || "PDF preview"}
              src={`${url}#toolbar=1`}
              className="h-[70vh] w-full border-0 bg-white"
            />
          ) : kind === "docx" ? (
            <iframe
              title={attachment?.file_name || "Document preview"}
              src={officeViewerUrl}
              className="h-[70vh] w-full border-0 bg-white"
            />
          ) : (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-3 px-6 text-center">
              <FileText className="h-10 w-10 text-gray-300" />
              <div>
                <p className="text-sm font-medium text-gray-800">
                  Preview not supported for this file type
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  Use Open or Download to view the file.
                </p>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
