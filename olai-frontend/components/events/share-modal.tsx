import { useState, useEffect } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Copy, Check, Link as LinkIcon, X, Download } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import toast from "react-hot-toast";
import { getPublicShareUrl } from "@/lib/publicShareUrl";
import { appendLandingShareUtmParams } from "@/lib/landingShareUrl";

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  shareUtm?: Record<string, string> | null;
  event: {
    id: string;
    name: string;
    start_date: string;
  };
}

export default function ShareModal({
  isOpen,
  onClose,
  workspaceSlug,
  subdomainEnabled,
  shareUtm,
  event,
}: ShareModalProps) {
  const [shareUrl, setShareUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (event?.id) {
      setShareUrl(
        appendLandingShareUtmParams(
          getPublicShareUrl({
            workspaceSlug,
            subdomainEnabled,
            type: "event",
            id: event.id,
          }),
          {
            eventId: event.id,
            eventName: event.name,
            workspaceSlug,
            shareUtm,
          },
        ),
      );
    }
  }, [event?.id, event?.name, workspaceSlug, subdomainEnabled, shareUtm]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success("Link copied to clipboard!");
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      toast.error("Failed to copy link");
    }
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return "";
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Share landing page</h2>
            <p className="text-sm text-gray-500">
              Copy the landing page link below to share this event.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
              <LinkIcon className="w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={shareUrl}
                readOnly
                className="bg-transparent border-none focus:ring-0 text-sm text-gray-600 flex-1 truncate font-medium"
              />
            </div>
            <Button
              onClick={handleCopy}
              className={
                copied
                  ? "bg-green-600 hover:bg-green-700"
                  : ""
              }
            >
              {copied ? (
                <Check className="w-4 h-4 mr-2" />
              ) : (
                <Copy className="w-4 h-4 mr-2" />
              )}
              {copied ? "Copied" : "Copy Link"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
