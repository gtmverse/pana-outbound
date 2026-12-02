import { Button } from "@/components/ui/button";
import {
  MoreVertical,
  Trash2,
  Download,
  Edit2,
  Calendar,
  HardDrive,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useState } from "react";

interface IndividualAssetCardProps {
  asset: any;
  getFileIcon: (type: string) => JSX.Element;
  formatFileSize: (bytes: number) => string;
  formatDate: (date: string) => string;
  handleDownloadAsset: (asset: any) => void;
  handlePreviewAsset?: (asset: any) => void;
  handleDeleteAsset: (id: string) => void;
  handleRenameAsset: (id: string, newName: string) => Promise<void>;
  selectedAssets: string[];
  toggleAssetSelection: (id: string) => void;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  }
}

export function IndividualAssetCard({
  asset,
  getFileIcon,
  formatFileSize,
  formatDate,
  handleDownloadAsset,
  handlePreviewAsset,
  handleDeleteAsset,
  handleRenameAsset,
  selectedAssets,
  toggleAssetSelection,
  permissions,
}: IndividualAssetCardProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [newName, setNewName] = useState(asset.file_name || asset.name || "");

  const canEdit = permissions?.canEdit;
  const canDelete = permissions?.canDelete;

  const handleRename = async () => {
    if (newName.trim() && newName !== asset.file_name) {
      try {
        await handleRenameAsset(asset.id, newName.trim());
        setIsRenaming(false);
      } catch (error) {
        // Error is already handled in parent component
        setNewName(asset.file_name || asset.name || "");
      }
    } else {
      setIsRenaming(false);
      setNewName(asset.file_name || asset.name || "");
    }
  };

  const isImage =
    asset.mime_type?.startsWith("image/") || asset.type === "image";

  return (
    <div className="group bg-white border border-gray-200 rounded-xl shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col h-full">
      {/* Asset Preview */}
      <div
        className="relative aspect-[4/3] bg-gray-50 flex items-center justify-center overflow-hidden cursor-pointer"
        onClick={() => handlePreviewAsset?.(asset)}
      >
        {/* Dropdown Menu - Top Right */}
        <div className="absolute top-2 right-2 z-10 opacity-0 group-hover:opacity-100 transition-opacity">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 bg-white/90 hover:bg-white shadow-sm"
                onClick={(e) => e.stopPropagation()}
              >
                <MoreVertical className="w-4 h-4 text-gray-600" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  handleDownloadAsset(asset);
                }}
              >
                <Download className="w-4 h-4 mr-2" />
                Download
              </DropdownMenuItem>
              {canEdit && (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsRenaming(true);
                  }}
                >
                  <Edit2 className="w-4 h-4 mr-2" />
                  Rename
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteAsset(asset.id);
                  }}
                  className="text-red-600 focus:text-red-600"
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {isImage ? (
          <img
            src={asset.url || asset.file}
            alt={asset.file_name || asset.name}
            className="w-full h-full object-cover hover:opacity-80 transition-opacity"
          />
        ) : (
          <div className="transform scale-125">
            {getFileIcon(asset.mime_type || asset.type)}
          </div>
        )}
      </div>

      {/* Asset Details */}
      <div className="p-4  flex justify-between ">
        {/* File Name */}
        {isRenaming ? (
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onBlur={handleRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleRename();
              if (e.key === "Escape") {
                setIsRenaming(false);
                setNewName(asset.file_name || asset.name || "");
              }
            }}
            className="w-full px-2 py-1 text-sm font-medium text-gray-900 border border-blue-500 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
            autoFocus
          />
        ) : (
          <div className="flex items-center justify-between w-full  gap-1.5">
            <h3
              title={asset.file_name || asset.name}
              className="font-semibold truncate text-gray-900  text-sm"
            >
              {asset.file_name || asset.name}
            </h3>

            <span>{formatDate(asset.created_at)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
