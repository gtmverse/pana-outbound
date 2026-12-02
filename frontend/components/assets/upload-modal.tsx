import { useState, useCallback } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  UploadCloud,
  X,
  File,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "react-hot-toast";

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUpload: (
    files: File[],
    onProgress: (fileName: string, progress: number) => void
  ) => Promise<void>;
  maxFileSize?: number; // bytes
  isLoading?: boolean;
}

export function UploadModal({
  isOpen,
  onClose,
  onUpload,
  maxFileSize = 50 * 1024 * 1024, // 50MB default
  isLoading = false,
}: UploadModalProps) {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>(
    {}
  );
  const [uploadingFiles, setUploadingFiles] = useState<Set<string>>(new Set());

  const handleFiles = (files: File[]) => {
    const validFiles: File[] = [];
    const invalidFiles: string[] = [];

    files.forEach((file) => {
      if (file.size > maxFileSize) {
        invalidFiles.push(file.name);
      } else {
        validFiles.push(file);
      }
    });

    if (invalidFiles.length > 0) {
      toast.error(
        `Some files exceeded the ${formatFileSize(
          maxFileSize
        )} limit: ${invalidFiles.join(", ")}`
      );
    }

    setSelectedFiles((prev) => [...prev, ...validFiles]);
  };

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragActive(false);

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFiles(Array.from(e.dataTransfer.files));
      }
    },
    [maxFileSize]
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(Array.from(e.target.files));
    }
    // Reset value so same file can be selected again if needed (though we clear on close)
    e.target.value = "";
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  };

  const handleConfirmUpload = async () => {
    if (selectedFiles.length === 0) return;

    // Mark all files as uploading
    setUploadingFiles(new Set(selectedFiles.map((f) => f.name)));
    setUploadProgress(
      Object.fromEntries(selectedFiles.map((f) => [f.name, 0]))
    );

    // Progress callback for parent to update
    const onProgress = (fileName: string, progress: number) => {
      setUploadProgress((prev) => ({
        ...prev,
        [fileName]: Math.min(progress, 100),
      }));
    };

    try {
      // Call parent's upload handler
      await onUpload(selectedFiles, onProgress);

      // Mark all as complete (100%)
      selectedFiles.forEach((f) => {
        setUploadProgress((prev) => ({
          ...prev,
          [f.name]: 100,
        }));
      });

      // Clear after a brief delay to show completion
      setTimeout(() => {
        setSelectedFiles([]);
        setUploadProgress({});
        setUploadingFiles(new Set());
        onClose();
      }, 1500);
    } catch (error) {
      // Clear uploading state on error
      setUploadingFiles(new Set());
      toast.error("Upload failed. Please try again.");
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Upload Files</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div
            className={cn(
              "border-2 border-dashed rounded-lg p-8 flex flex-col items-center justify-center transition-colors cursor-pointer bg-gray-50",
              dragActive
                ? "border-primary bg-primary/10"
                : "border-gray-300 hover:border-orange-400 hover:bg-orange-50/10"
            )}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            onClick={() =>
              document.getElementById("modal-file-upload")?.click()
            }
          >
            <input
              id="modal-file-upload"
              type="file"
              multiple
              className="hidden"
              onChange={handleChange}
            />
            <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm mb-3">
              <UploadCloud className="w-6 h-6 text-primary" />
            </div>
            <p className="text-sm font-medium text-gray-700">
              Click to upload or drag and drop
            </p>
            <p className="text-xs text-gray-500 mt-1">
              SVG, PNG, JPG, or GIF (max {formatFileSize(maxFileSize)})
            </p>
          </div>

          {selectedFiles.length > 0 && (
            <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
              <p className="text-xs font-semibold text-gray-500 uppercase">
                Selected Files ({selectedFiles.length})
              </p>
              {selectedFiles.map((file, index) => {
                const progress = uploadProgress[file.name] ?? 0;
                const isUploading = uploadingFiles.has(file.name);
                const isComplete = isUploading && progress === 100;

                return (
                  <div
                    key={index}
                    className="flex items-center justify-between p-2 bg-white border border-gray-100 rounded-md shadow-sm"
                  >
                    <div className="flex items-center gap-3 overflow-hidden flex-1">
                      <div className="w-8 h-8 bg-gray-100 rounded flex items-center justify-center flex-shrink-0">
                        {isUploading && !isComplete && (
                          <Loader2 className="w-4 h-4 text-primary animate-spin" />
                        )}
                        {isComplete && (
                          <CheckCircle2 className="w-4 h-4 text-green-500" />
                        )}
                        {!isUploading && (
                          <File className="w-4 h-4 text-gray-500" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-gray-700 truncate">
                          {file.name}
                        </p>
                        <p className="text-xs text-gray-400">
                          {formatFileSize(file.size)}
                        </p>
                      </div>
                    </div>

                    {isUploading ? (
                      <div className="flex items-center gap-2 ml-3 flex-shrink-0">
                        <div className="w-16 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full transition-all duration-300"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="text-xs font-medium text-gray-600 w-8 text-right">
                          {progress}%
                        </span>
                      </div>
                    ) : (
                      <button
                        onClick={() => removeFile(index)}
                        disabled={isUploading}
                        className="p-1 hover:bg-red-50 text-gray-400 hover:text-red-500 rounded transition-colors disabled:opacity-50"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2 p-3 bg-blue-50 text-blue-700 rounded-md text-xs">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <p>
              Files exceeding {formatFileSize(maxFileSize)} will be
              automatically skipped.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={uploadingFiles.size > 0}
          >
            Cancel
          </Button>
          <Button
            onClick={handleConfirmUpload}
            disabled={selectedFiles.length === 0 || uploadingFiles.size > 0}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            {uploadingFiles.size > 0
              ? "Uploading..."
              : `Upload ${selectedFiles.length} file(s)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
