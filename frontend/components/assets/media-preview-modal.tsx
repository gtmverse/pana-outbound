import { useState, useEffect, useCallback } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

interface MediaPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  assets: any[];
  currentAssetId: string | null;
  onAssetChange?: (assetId: string) => void;
  handleDownloadAsset: (asset: any) => void;
}

export function MediaPreviewModal({
  isOpen,
  onClose,
  assets,
  currentAssetId,
  onAssetChange,
  handleDownloadAsset,
}: MediaPreviewModalProps) {
  const [zoom, setZoom] = useState(100);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Filter previewable assets (images and videos) - memoized to prevent re-filtering
  const previewableAssets = assets.filter((asset) => {
    const mimeType = asset.mime_type?.toLowerCase() || "";
    const type = asset.type?.toLowerCase() || "";
    return (
      mimeType.startsWith("image/") ||
      type === "image" ||
      mimeType.startsWith("video/") ||
      type === "video"
    );
  });

  const currentAsset = previewableAssets?.[currentIndex];

  // Set initial index based on currentAssetId when modal opens
  useEffect(() => {
    if (currentAssetId && isOpen) {
      const index = previewableAssets.findIndex((a) => a.id === currentAssetId);
      if (index !== -1) {
        setCurrentIndex(index);
      } else {
        setCurrentIndex(0);
      }
      setZoom(100);
    }
  }, [currentAssetId, isOpen]);

  const isImage =
    currentAsset?.mime_type?.startsWith("image/") ||
    currentAsset?.type === "image";
  const isVideo =
    currentAsset?.mime_type?.startsWith("video/") ||
    currentAsset?.type === "video";

  const handlePrevious = useCallback(() => {
    setCurrentIndex((prev) => {
      const length = previewableAssets.length;
      return prev === 0 ? length - 1 : prev - 1;
    });
    setZoom(100);
  }, [previewableAssets.length]);

  const handleNext = useCallback(() => {
    setCurrentIndex((prev) => {
      const length = previewableAssets.length;
      return prev === length - 1 ? 0 : prev + 1;
    });
    setZoom(100);
  }, [previewableAssets.length]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!isOpen) return;

      switch (e.key) {
        case "ArrowLeft":
          e.preventDefault();
          handlePrevious();
          break;
        case "ArrowRight":
          e.preventDefault();
          handleNext();
          break;
        case "Escape":
          e.preventDefault();
          onClose();
          break;
      }
    },
    [isOpen, handlePrevious, handleNext, onClose]
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  if (!currentAsset || previewableAssets.length === 0) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-7xl w-full aspect-video flex flex-col p-0 bg-transparent border-0 shadow-none">
        {/* Preview Area */}
        <div className="flex-1 flex items-center justify-center overflow-auto bg-transparent relative">
          {isImage && (
            <div className="flex items-center justify-center w-full h-full p-4">
              <img
                src={currentAsset.url || currentAsset.file}
                alt={currentAsset.file_name || currentAsset.name}
                style={{
                  maxWidth: "100%",
                  maxHeight: "100%",
                  width: "auto",
                  height: "auto",
                  transform: `scale(${zoom / 100})`,
                }}
                className="object-contain transition-transform duration-200"
              />
            </div>
          )}

          {isVideo && (
            <video
              src={currentAsset.url || currentAsset.file}
              controls
              className="w-full h-full max-w-full max-h-full"
              style={{ maxWidth: "100%", maxHeight: "100%" }}
            />
          )}

          {/* Navigation Arrows */}
          {previewableAssets.length > 1 && (
            <>
              <Button
                size="icon"
                variant="ghost"
                onClick={handlePrevious}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-white hover:bg-white/20 bg-black/50  rounded-full h-12 w-12"
                title="Previous (← arrow)"
              >
                <ChevronLeft className="w-6 h-6" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                onClick={handleNext}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-white hover:bg-white/20 bg-black/50  rounded-full h-12 w-12"
                title="Next (→ arrow)"
              >
                <ChevronRight className="w-6 h-6" />
              </Button>
            </>
          )}

          <Button
            size="icon"
            variant="ghost"
            onClick={() => handleDownloadAsset(currentAsset)}
            className="absolute top-4 right-16 text-white hover:bg-white/20 bg-black/50 rounded-full h-10 w-10"
            title="Download"
          >
            <Download className="w-4 h-4" />
          </Button>

          <Button
            size="icon"
            variant="ghost"
            onClick={onClose}
            className="absolute top-4 right-4 text-white hover:bg-white/20 bg-black/50 rounded-full h-10 w-10"
          >
            <X className="w-4 h-4" />
          </Button>

          {/* File Counter */}
          {previewableAssets.length > 1 && (
            <div className="absolute top-4 left-4 text-white text-sm bg-black/50 px-3 py-1.5 rounded-full max-w-xs truncate">
              {currentAsset?.file_name || currentAsset?.name || "Unknown"}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
