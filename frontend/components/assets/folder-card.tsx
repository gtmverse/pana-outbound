import { Button } from "@/components/ui/button";
import {
  Folder,
  MoreVertical,
  Trash2,
  Upload,
  Eye,
  Download,
  Calendar,
  User,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useState } from "react";

interface FolderCardProps {
  group: any;
  assets: any[];
  onDelete: () => void;
  onClick: () => void;
  getFileIcon: (type: string) => JSX.Element;
  formatFileSize: (bytes: number) => string;
  formatDate: (date: string) => string;
  handleDownloadAsset: (asset: any) => void;
  handlePreviewAsset?: (asset: any) => void;
  handleDeleteAsset: (id: string) => void;
  selectedAssets: string[];
  toggleAssetSelection: (id: string) => void;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  }
}

export function FolderCard({
  group,
  assets,
  onDelete,
  onClick,
  getFileIcon,
  formatFileSize,
  formatDate,
  handleDownloadAsset,
  handlePreviewAsset,
  handleDeleteAsset,
  selectedAssets,
  toggleAssetSelection,
  permissions,
}: FolderCardProps) {
  // We show up to 4 assets as a preview in the grid
  const previewAssets = assets.slice(0, 4);

  return (
    <div
      onClick={onClick}
      className="cursor-pointer p-4 group bg-white border border-gray-200 rounded-xl shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col h-full"
    >
      {/* Header */}
      <div className="flex items-center justify-between ">
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="min-w-0">
            <h3
              title={group.name}
              className="font-semibold text-gray-900 truncate"
            >
              {group.name}
            </h3>
          </div>
        </div>
        <div
          className="flex items-center gap-1 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {permissions?.canDelete && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" className="h-8 w-8">
                  <MoreVertical className="w-4 h-4 text-gray-400" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={onDelete}
                  className="text-red-600 focus:text-red-600"
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete Folder
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Asset Details / Grid View */}
      <div className="py-4 flex-1">
        {assets.length === 0 ? (
          <div className="h-32 flex items-center justify-center text-gray-400 ">
            <p className="text-xs">No assets</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {/* Show first 3 assets or fewer */}
            {assets.slice(0, 3).map((asset) => (
              <div
                key={asset.id}
                className="relative aspect-[4/3] bg-gray-50 rounded-lg border border-gray-100 flex items-center justify-center overflow-hidden cursor-pointer group/asset hover:opacity-80 transition-opacity"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePreviewAsset?.(asset);
                }}
              >
                {/* Thumbnail / Icon */}
                {asset.mime_type?.startsWith("image/") ||
                  asset.type === "image" ? (
                  <img
                    src={asset.url || asset.file}
                    alt={asset.file_name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="transform scale-110">
                    {getFileIcon(asset.mime_type || asset.type)}
                  </div>
                )}
              </div>
            ))}

            {/* Fourth Slot: Either the 4th asset (if total is exactly 4) or the Count Card (if total > 4) */}
            {assets.length === 4 && (
              <div
                key={assets[3].id}
                className="relative aspect-[4/3] bg-gray-50 rounded-lg border border-gray-100 flex items-center justify-center overflow-hidden cursor-pointer hover:opacity-80 transition-opacity"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePreviewAsset?.(assets[3]);
                }}
              >
                {assets[3].mime_type?.startsWith("image/") ||
                  assets[3].type === "image" ? (
                  <img
                    src={assets[3].url || assets[3].file}
                    alt={assets[3].file_name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="transform scale-110">
                    {getFileIcon(assets[3].mime_type || assets[3].type)}
                  </div>
                )}
              </div>
            )}

            {assets.length > 4 && (
              <div className="aspect-[4/3] bg-white rounded-lg border border-gray-200 flex items-center justify-center">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-teal-500 flex items-center justify-center text-white text-xs font-medium">
                    +{assets.length - 3}
                  </div>
                  <span className="text-sm text-gray-600 font-medium">
                    Files
                  </span>
                </div>
              </div>
            )}

            {/* If less than 4 items, fill empty space? No, typical grid layout handles this naturally. */}
          </div>
        )}
      </div>

      {/* Footer / Meta Info */}
      <div className=" flex items-center justify-between text-xs text-gray-500">
        <div className="flex items-center gap-1.5" title="Created by">
          <User className="w-3.5 h-3.5 text-gray-400" />
          <span className="truncate max-w-[100px]">
            {group.created_by_name || "Unknown"}
          </span>
        </div>
        <div className="flex items-center gap-1.5" title="Created on">
          <Calendar className="w-3.5 h-3.5 text-gray-400" />
          <span>{formatDate(group.created_at)}</span>
        </div>
      </div>
    </div>
  );
}
