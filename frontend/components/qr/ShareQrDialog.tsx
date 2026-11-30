// @ts-nocheck
import type { RefObject } from "react";
import { QRCodeCanvas } from "qrcode.react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type ShareDialogKind = "landing";

const SHARE_LABELS: Record<ShareDialogKind, string> = {
  landing: "Landing page link",
};

export default function ShareQrDialog({
  open,
  kind,
  url,
  copied,
  onOpenChange,
  onCopy,
  qrRef,
  onDownload,
}: {
  open: boolean;
  kind: ShareDialogKind | null;
  url: string;
  copied: boolean;
  onOpenChange: (open: boolean) => void;
  onCopy: () => void;
  qrRef: RefObject<HTMLDivElement | null>;
  onDownload: () => void;
}) {
  if (!kind) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="border-b border-gray-100 px-6 py-4">
          <DialogTitle className="text-base font-semibold">
            {SHARE_LABELS[kind]}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4 px-6 py-5">
          {url ? (
            <>
              <div
                ref={qrRef}
                className="mx-auto rounded-lg border border-gray-200 bg-white p-3"
              >
                <QRCodeCanvas value={url} size={180} level="H" includeMargin />
              </div>
              <Input
                readOnly
                value={url}
                title={url}
                className="h-9 font-mono text-xs text-gray-700"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 flex-1 text-xs sm:flex-none"
                  onClick={onCopy}
                >
                  {copied ? "Copied" : "Copy"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 flex-1 text-xs sm:flex-none"
                  onClick={() =>
                    window.open(url, "_blank", "noopener,noreferrer")
                  }
                >
                  Open
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 flex-1 text-xs sm:flex-none"
                  onClick={onDownload}
                >
                  Download PNG
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-gray-500">Link unavailable.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
