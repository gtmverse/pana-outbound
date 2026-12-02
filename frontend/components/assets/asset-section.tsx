// @ts-nocheck
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Folder,
  MoreVertical,
  Trash2,
  Upload,
  Eye,
  Download,
  LayoutGrid,
  List,
  Edit2,
  FileIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/ui/user-avatar";

interface AssetSectionProps {
  title: string;
  assets: any[];
  onUpload: () => void;
  onDelete?: () => void;
  description?: string;
  selectedAssets?: string[];
  toggleAssetSelection?: (id: string) => void;
  getFileIcon?: (type: string) => JSX.Element;
  formatFileSize?: (bytes: number) => string;
  formatDate?: (date: string) => string;
  handleDownloadAsset?: (asset: any) => void;
  handleDeleteAsset?: (id: string) => void;
  handleRenameAsset: (id: string, newName: string) => Promise<void>;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  }
}

export function AssetSection({
  title,
  assets,
  onUpload,
  onDelete,
  description,
  selectedAssets = [],
  toggleAssetSelection = () => { },
  getFileIcon = () => <div />,
  formatFileSize = () => "",
  formatDate = () => "",
  handleDownloadAsset = () => { },
  handleDeleteAsset = () => { },
  handleRenameAsset,
  permissions,
}: AssetSectionProps) {
  const [viewMode, setViewMode] = useState<"list" | "grid">("grid");

  // Rename State
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [assetToRename, setAssetToRename] = useState<any>(null);
  const [newName, setNewName] = useState("");
  const [isRenaming, setIsRenaming] = useState(false);

  const canCreate = permissions?.canCreate;
  const canEdit = permissions?.canEdit;
  const canView = permissions?.canView;
  const canDelete = permissions?.canDelete;

  const openRenameModal = (asset: any) => {
    setAssetToRename(asset);
    setNewName(asset.file_name);
    setRenameModalOpen(true);
  };

  const submitRename = async () => {
    if (!assetToRename || !newName.trim()) return;

    setIsRenaming(true);
    try {
      await handleRenameAsset(assetToRename.id, newName);
      setRenameModalOpen(false);
    } catch (error) {
      console.error("Rename failed", error);
    } finally {
      setIsRenaming(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* View Toggle Header */}
      {/* View Toggle Header - Only show if there are assets */}
      {assets.length > 0 && (
        <div className="flex items-center justify-between">
          <div className="flex bg-gray-100 rounded-lg p-1">
            <button
              onClick={() => setViewMode("grid")}
              className={`p-1.5 rounded-md transition-all ${viewMode === "grid"
                ? "bg-white shadow-sm text-blue-600"
                : "text-gray-500 hover:text-gray-700"
                }`}
              title="Grid View"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`p-1.5 rounded-md transition-all ${viewMode === "list"
                ? "bg-white shadow-sm text-blue-600"
                : "text-gray-500 hover:text-gray-700"
                }`}
              title="List View"
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Empty State / Upload Box */}
      {assets.length === 0 && (
        <div className="border-2 border-dashed border-gray-200 rounded-xl p-8 flex flex-col items-center justify-center text-center bg-gray-50/50 hover:bg-gray-50 transition-colors">
          <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm mb-4">
            <Upload className="w-6 h-6 text-gray-400" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900 mb-1">
            No files in this folder
          </h3>
          <p className="text-xs text-gray-500 mb-4 max-w-xs">
            Upload images, documents, or other files to this folder.
          </p>
          {canCreate && (
            <div className="relative">
              <Button
                variant="outline"
                className="bg-white hover:bg-gray-50"
                onClick={onUpload}
              >
                Upload Files
              </Button>
            </div>
          )}
        </div>
      )}

      {assets.length > 0 &&
        (viewMode === "list" ? (
          // LIST VIEW
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-[#F9FAFB] border-b border-gray-200">
                  <tr>
                    <th className="px-6 py-3 text-left w-10">
                      <input
                        type="checkbox"
                        checked={
                          assets.length > 0 &&
                          selectedAssets.length === assets.length
                        }
                        onChange={() => { }}
                        className="w-4 h-4 text-primary border-gray-300 rounded focus:ring-primary"
                      />
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Name
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Uploaded By
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Size
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Date
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {assets.map((asset: any) => (
                    <tr
                      key={asset.id}
                      className="hover:bg-gray-50 transition-colors group cursor-pointer"
                      onClick={() => window.open(asset.url, "_blank")}
                    >
                      <td
                        className="px-6 py-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={selectedAssets.includes(asset.id)}
                          onChange={() => toggleAssetSelection(asset.id)}
                          className="w-4 h-4 text-primary border-gray-300 rounded focus:ring-primary"
                        />
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-start gap-3">
                          <div className="flex-shrink-0 mt-1">
                            {getFileIcon(asset.mime_type || asset.type)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p
                              className="text-sm font-medium text-gray-900 truncate max-w-[200px]"
                              title={asset.file_name}
                            >
                              {asset.file_name || "Untitled"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <UserAvatar
                            name={asset.created_by_name || "User"}
                            size="xs"
                            className="shrink-0 border border-gray-200"
                          />
                          <span className="text-sm text-gray-700 truncate max-w-[100px]">
                            {asset.created_by_name || "Unknown"}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="text-sm text-gray-700">
                          {formatFileSize(asset.file_size)}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <span className="text-sm text-gray-700">
                          {formatDate(asset.created_at)}
                        </span>
                      </td>
                      <td
                        className="px-6 py-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-2">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button className="p-1 hover:bg-gray-100 rounded text-gray-400 hover:text-gray-600">
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {canView && (
                                <DropdownMenuItem
                                  onClick={() => window.open(asset.url, "_blank")}
                                >
                                  <Eye className="w-4 h-4 mr-2" /> View
                                </DropdownMenuItem>
                              )}
                              {canEdit && (
                                <DropdownMenuItem
                                  onClick={() => openRenameModal(asset)}
                                >
                                  <Edit2 className="w-4 h-4 mr-2" /> Rename
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem
                                onClick={() => handleDownloadAsset(asset)}
                              >
                                <Download className="w-4 h-4 mr-2" /> Download
                              </DropdownMenuItem>
                              {canDelete && (
                                <DropdownMenuItem
                                  className="text-red-600"
                                  onClick={() => handleDeleteAsset(asset.id)}
                                >
                                  <Trash2 className="w-4 h-4 mr-2" /> Delete
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          // GRID VIEW
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {assets.map((asset) => (
              <div
                key={asset.id}
                className="group relative bg-white border border-gray-200 hover:border-blue-400 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col"
                onClick={() => window.open(asset.url, "_blank")}
              >
                {/* Preview Area */}
                <div className="aspect-[4/3] bg-gray-50 flex items-center justify-center border-b border-gray-100 relative overflow-hidden">
                  {/* If image, show preview, else show icon */}
                  {asset.mime_type?.startsWith("image/") ||
                    asset.type === "image" ? (
                    <img
                      src={asset.url || asset.file}
                      alt={asset.file_name}
                      className="w-full h-full object-cover transition-transform group-hover:scale-105"
                    />
                  ) : (
                    <div className="transform transition-transform group-hover:scale-110">
                      {getFileIcon(asset.mime_type || asset.type)}
                    </div>
                  )}

                  {/* Overlay Actions */}
                  <div
                    className="absolute inset-x-0 top-0 p-2 flex justify-end opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button className="p-1.5 bg-white/90 hover:bg-white rounded-full text-gray-600 shadow-sm">
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canView && (
                          <DropdownMenuItem
                            onClick={() => window.open(asset.url, "_blank")}
                          >
                            <Eye className="w-4 h-4 mr-2" /> View
                          </DropdownMenuItem>
                        )}
                        {canEdit && (
                          <DropdownMenuItem
                            onClick={() => openRenameModal(asset)}
                          >
                            <Edit2 className="w-4 h-4 mr-2" /> Rename
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onClick={() => handleDownloadAsset(asset)}
                        >
                          <Download className="w-4 h-4 mr-2" /> Download
                        </DropdownMenuItem>
                        {canDelete && (
                          <DropdownMenuItem
                            className="text-red-600"
                            onClick={() => handleDeleteAsset(asset.id)}
                          >
                            <Trash2 className="w-4 h-4 mr-2" /> Delete
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Footer Info */}
                <div className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className="text-sm font-medium text-gray-900 truncate flex-1"
                      title={asset.file_name}
                    >
                      {asset.file_name}
                    </p>
                  </div>
                  <div className="flex items-center justify-between mt-1 text-xs text-gray-500">
                    <span>{formatFileSize(asset.file_size)}</span>
                    <span>{formatDate(asset.created_at)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ))}

      {/* Rename Dialog */}
      <Dialog open={renameModalOpen} onOpenChange={setRenameModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename Asset</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Enter new name"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitRename} disabled={isRenaming}>
              {isRenaming ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
