import React from "react";
import { UploadCloud, X } from "lucide-react";
import { toast } from "react-hot-toast";
import { cn } from "@/lib/utils";

interface LogoUploadProps {
  value: string; // The existing URL or local preview URL
  onFileSelect: (file: File | null) => void;
  onRemove?: () => void;
  disabled?: boolean;
  alt?: string;
  emptyLabel?: string;
  hint?: string;
}

export function LogoUpload({
  value,
  onFileSelect,
  onRemove,
  disabled,
  alt = "Company logo",
  emptyLabel = "Upload Logo",
  hint = "PNG, JPG (Max 2MB)",
}: LogoUploadProps) {
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please upload an image file");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error("File size must be less than 2MB");
      return;
    }

    onFileSelect(file);
  };

  const removeLogo = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    if (onRemove) onRemove();
    else onFileSelect(null);
  };

  return (
    <div className="space-y-4">
      {value ? (
        <div className="relative w-32 h-32 rounded-lg overflow-hidden border bg-gray-50 group">
          <img
            src={value}
            alt={alt}
            className="w-full h-full object-contain p-2"
          />
          {!disabled && (
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <button
                onClick={removeLogo}
                className="p-1.5 bg-white rounded-full text-red-600 hover:bg-red-50 transition-colors"
                type="button"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <label
          className={cn(
            "flex flex-col items-center justify-center w-32 h-32 border-2 border-dashed rounded-lg transition-colors border-gray-300",
            disabled
              ? "bg-gray-50 cursor-not-allowed"
              : "cursor-pointer hover:bg-gray-50 hover:border-primary",
          )}
        >
          <div className="flex flex-col items-center justify-center text-center p-2">
            <>
              <UploadCloud className="w-6 h-6 text-gray-400 mb-1" />
              <p className="text-[10px] text-gray-500 font-semibold leading-tight">
                {disabled ? alt : emptyLabel}
              </p>
              {!disabled && (
                <p className="text-[8px] text-gray-400 mt-1">{hint}</p>
              )}
            </>
          </div>
          {!disabled && (
            <input
              type="file"
              className="hidden"
              accept="image/*"
              onChange={handleFileChange}
            />
          )}
        </label>
      )}
    </div>
  );
}
