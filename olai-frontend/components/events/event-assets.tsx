// @ts-nocheck
import { useState, useEffect } from "react";
import { Image, FileText, File, ArrowLeft } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";
import assetsService, { assetGroupId } from "@/lib/assetsService";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";

// Subcomponents
import { AssetsHeader } from "@/components/events/assets/assets-header";
import { StatsCards } from "@/components/events/assets/stats-cards";
import {
  SearchAndFilter,
  SortOption,
} from "@/components/events/assets/search-filter";
import { AssetSection } from "@/components/events/assets/asset-section";
import { FolderCard } from "@/components/events/assets/folder-card";
import { IndividualAssetCard } from "@/components/events/assets/individual-asset";
import { CreateFolderModal } from "@/components/events/assets/create-folder-modal";
import { DeleteConfirmationModal } from "@/components/events/assets/delete-confirmation-modal";
import { UploadModal } from "@/components/events/assets/upload-modal";
import { MediaPreviewModal } from "@/components/events/assets/media-preview-modal";

interface EventAssetsProps {
  workspaceId: string;
  eventId?: string;
  leadId?: string;
  module?: "event" | "lead";
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  }
}

export default function EventAssets({
  workspaceId,
  eventId,
  leadId,
  module,
  permissions,
}: EventAssetsProps) {
  const resolvedModule = module ?? (leadId ? "lead" : "event");
  const moduleId = leadId ?? eventId ?? "";
  const [assets, setAssets] = useState<any[]>([]);
  const [assetGroups, setAssetGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedAssets, setSelectedAssets] = useState<string[]>([]);
  const [currentSort, setCurrentSort] = useState<SortOption>("date_desc");
  const [activeFilters, setActiveFilters] = useState<string[]>([]);

  // Navigation State
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);

  // Modal states
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadTargetFolderId, setUploadTargetFolderId] = useState<
    string | null
  >(null);
  const [folderForm, setFolderForm] = useState({ name: "", description: "" });
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);

  // Delete Modal State
  const [deleteModal, setDeleteModal] = useState<{
    isOpen: boolean;
    type: "folder" | "asset" | null;
    id: string | null;
    title: string;
    description: string;
  }>({
    isOpen: false,
    type: null,
    id: null,
    title: "",
    description: "",
  });
  const [isDeleting, setIsDeleting] = useState(false);

  const [uploadProgress, setUploadProgress] = useState<{
    [key: string]: number;
  }>({});

  // Preview Modal State
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);

  useEffect(() => {
    if (moduleId && workspaceId) {
      fetchData();
    }
  }, [moduleId, workspaceId, resolvedModule]);

  const fetchData = async () => {
    try {
      setLoading(true);

      const [groupsData, attachmentsData] = await Promise.all([
        assetsService.getAssetGroups(workspaceId, resolvedModule, moduleId),
        assetsService.getAttachments(workspaceId, resolvedModule, moduleId),
      ]);

      // Handle paginated response with results array
      let groups = [];
      if (groupsData) {
        if (Array.isArray(groupsData)) {
          groups = groupsData;
        } else if (groupsData.results && Array.isArray(groupsData.results)) {
          groups = groupsData.results;
        } else if (typeof groupsData === "object") {
          groups = [groupsData];
        }
      }

      let assetList = [];
      if (attachmentsData) {
        if (Array.isArray(attachmentsData)) {
          assetList = attachmentsData;
        } else if (
          attachmentsData.results &&
          Array.isArray(attachmentsData.results)
        ) {
          assetList = attachmentsData.results;
        } else if (typeof attachmentsData === "object") {
          assetList = [attachmentsData];
        }
      }

      setAssetGroups(groups);
      setAssets(assetList);
    } catch (error) {
      toast.error("Failed to load assets");
      setAssetGroups([]);
      setAssets([]);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateFolder = async () => {
    if (!folderForm.name.trim()) {
      toast.error("Folder name is required");
      return;
    }

    try {
      setIsCreatingFolder(true);
      const newGroup = await assetsService.createAssetGroup(
        workspaceId,
        resolvedModule,
        moduleId,
        folderForm,
      );
      setAssetGroups((prev) => [newGroup, ...prev]);
      setShowFolderModal(false);
      setFolderForm({ name: "", description: "" });
      toast.success("Folder created successfully");
    } catch (error) {
      toast.error("Failed to create folder");
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const confirmDeleteFolder = (groupId: string) => {
    setDeleteModal({
      isOpen: true,
      type: "folder",
      id: groupId,
      title: "Delete Folder",
      description:
        "Are you sure? This will also delete all assets inside this folder. This action cannot be undone.",
    });
  };

  const confirmDeleteAsset = (assetId: string) => {
    setDeleteModal({
      isOpen: true,
      type: "asset",
      id: assetId,
      title: "Delete Asset",
      description:
        "Are you sure you want to delete this asset? This action cannot be undone.",
    });
  };

  const handlePerformDelete = async () => {
    if (!deleteModal.id || !deleteModal.type) return;

    setIsDeleting(true);
    try {
      if (deleteModal.type === "folder") {
        await assetsService.deleteAssetGroup(
          workspaceId,
          resolvedModule,
          moduleId,
          deleteModal.id,
        );
        setAssetGroups((prev) => prev.filter((g) => g.id !== deleteModal.id));
        setAssets((prev) =>
          prev.filter((a) => assetGroupId(a) !== deleteModal.id),
        );

        if (activeFolderId === deleteModal.id) {
          setActiveFolderId(null);
        }
        toast.success("Folder deleted");
      } else {
        await assetsService.deleteAttachment(workspaceId, deleteModal.id);
        setAssets((prev) =>
          prev.filter((asset) => asset.id !== deleteModal.id),
        );
        toast.success("Asset deleted");
      }
      setDeleteModal((prev) => ({ ...prev, isOpen: false }));
    } catch (error) {
      toast.error(`Failed to delete ${deleteModal.type}`);
    } finally {
      setIsDeleting(false);
    }
  };

  // Refactored upload logic to accept File[] directly
  const processUploads = async (
    files: File[],
    groupId: string | null = null,
    onProgress?: (fileName: string, progress: number) => void,
  ) => {
    if (!files || files.length === 0) return;

    for (let i = 0; i < files.length; i++) {
      // ... existing upload logic ...
      const file = files[i];
      const uploadId = Math.random().toString(36).substring(7);

      try {
        setUploadProgress((prev) => ({ ...prev, [uploadId]: 10 }));
        onProgress?.(file.name, 10);

        const presignedResponse = await assetsService.getPresignedUrl(
          workspaceId,
          resolvedModule,
          moduleId,
          {
            fileName: file.name,
            fileType: file.type,
            groupId: groupId || "general",
          },
        );

        // CRITICAL: Check what property name the backend returns
        const s3Key = presignedResponse.s3Key || presignedResponse.s3_key;
        const uploadUrl = presignedResponse.url;

        if (!s3Key) {
          throw new Error("Backend did not return s3_key");
        }

        setUploadProgress((prev) => ({ ...prev, [uploadId]: 40 }));
        onProgress?.(file.name, 40);

        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });

        if (!uploadResponse.ok) {
          throw new Error("S3 Upload failed");
        }

        setUploadProgress((prev) => ({ ...prev, [uploadId]: 80 }));
        onProgress?.(file.name, 80);

        // Extract file extension
        const fileExtension =
          file.name.split(".").pop()?.toLowerCase() || "unknown";

        const attachmentData = {
          module: resolvedModule,
          module_id: moduleId,
          file_name: file.name,
          file_size: file.size,
          mime_type: file.type,
          s3_key: s3Key,
          ...(resolvedModule === "lead"
            ? { lead_asset_group: groupId }
            : { asset_group: groupId }),
          extension_type: fileExtension, // Add this required field
          type: file.type.startsWith("image/")
            ? "image"
            : file.type.includes("pdf") || file.type.includes("word")
              ? "document"
              : file.type.includes("sheet") ||
                file.type.includes("excel") ||
                file.type.includes("csv")
                ? "sheet"
                : "other",
        };

        const newAttachment = await assetsService.createAttachment(
          workspaceId,
          attachmentData,
        );

        setAssets((prev) => [newAttachment, ...prev]);
        setUploadProgress((prev) => ({ ...prev, [uploadId]: 100 }));
        onProgress?.(file.name, 100);
        toast.success(`${file.name} uploaded successfully`);
      } catch (error) {
        toast.error(`Failed to upload ${file.name}`);
      } finally {
        setUploadProgress((prev) => {
          const newState = { ...prev };
          delete newState[uploadId];
          return newState;
        });
      }
    }
  };

  const openUploadModal = (groupId: string | null) => {
    setUploadTargetFolderId(groupId);
    setUploadModalOpen(true);
  };

  const toggleAssetSelection = (assetId: string) => {
    setSelectedAssets((prev) =>
      prev.includes(assetId)
        ? prev.filter((id) => id !== assetId)
        : [...prev, assetId],
    );
  };

  const handleRenameAsset = async (assetId: string, newName: string) => {
    try {
      await assetsService.updateAttachment(workspaceId, assetId, {
        file_name: newName,
      });

      setAssets((prev) =>
        prev.map((asset) =>
          asset.id === assetId ? { ...asset, file_name: newName } : asset,
        ),
      );

      toast.success("Asset renamed successfully");
    } catch (error) {
      toast.error("Failed to rename asset");
      throw error;
    }
  };
  const handleDownloadAsset = async (asset: any) => {
    try {
      const downloadUrl = await assetsService.getDownloadUrl(
        workspaceId,
        asset.id,
      );

      if (!downloadUrl) {
        toast.error("Download URL not available");
        return;
      }

      const response = await fetch(downloadUrl);
      if (!response.ok) throw new Error("Download failed");

      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = asset.file_name || "download";
      document.body.appendChild(a);
      a.click();

      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);

      toast.success("Download started");
    } catch (err) {
      console.error(err);
      toast.error("Failed to download asset");
    }
  };

  const handlePreviewAsset = (asset: any) => {
    const isImage =
      asset.mime_type?.startsWith("image/") || asset.type === "image";
    const isVideo =
      asset.mime_type?.startsWith("video/") || asset.type === "video";

    if (isImage || isVideo) {
      setPreviewAssetId(asset.id);
      setPreviewModalOpen(true);
    } else {
      // For non-previewable files, download instead
      handleDownloadAsset(asset);
    }
  };

  const filteredAssets = assets.filter((asset) => {
    const query = searchQuery.toLowerCase();

    const globalMatch =
      asset.name?.toLowerCase().includes(query) ||
      asset.file_name?.toLowerCase().includes(query) ||
      asset.description?.toLowerCase().includes(query) ||
      asset.file_type?.toLowerCase().includes(query) ||
      asset.mime_type?.toLowerCase().includes(query);

    // Apply type filters
    let typeMatch = true;
    if (activeFilters.length > 0) {
      typeMatch = activeFilters.some((filter) => {
        const mimeType = asset.mime_type?.toLowerCase() || "";
        const assetType = asset.type?.toLowerCase() || "";

        switch (filter) {
          case "images":
            return mimeType.includes("image") || assetType === "image";
          case "documents":
            return (
              mimeType.includes("document") ||
              mimeType.includes("word") ||
              mimeType.includes("text") ||
              assetType === "document"
            );
          case "pdf":
            return mimeType.includes("pdf");
          case "spreadsheets":
            return (
              mimeType.includes("sheet") ||
              mimeType.includes("excel") ||
              mimeType.includes("csv") ||
              assetType === "sheet"
            );
          case "videos":
            return mimeType.includes("video") || assetType === "video";
          case "audio":
            return mimeType.includes("audio") || assetType === "audio";
          case "archives":
            return (
              mimeType.includes("zip") ||
              mimeType.includes("rar") ||
              mimeType.includes("7z") ||
              mimeType.includes("tar")
            );
          case "other":
            return assetType === "other" || !assetType;
          default:
            return true;
        }
      });
    }

    if (activeFolderId) {
      return globalMatch && typeMatch && assetGroupId(asset) === activeFolderId;
    }

    return globalMatch && typeMatch;
  });

  // Sort assets based on currentSort
  const sortedAssets = [...filteredAssets].sort((a, b) => {
    switch (currentSort) {
      case "name_asc":
        return (a.file_name || a.name || "").localeCompare(
          b.file_name || b.name || "",
        );
      case "name_desc":
        return (b.file_name || b.name || "").localeCompare(
          a.file_name || a.name || "",
        );
      case "date_desc":
        return (
          new Date(b.created_at || 0).getTime() -
          new Date(a.created_at || 0).getTime()
        );
      case "date_asc":
        return (
          new Date(a.created_at || 0).getTime() -
          new Date(b.created_at || 0).getTime()
        );
      case "size_desc":
        return (b.file_size || 0) - (a.file_size || 0);
      case "size_asc":
        return (a.file_size || 0) - (b.file_size || 0);
      default:
        return 0;
    }
  });

  const getFileIcon = (fileType: string) => {
    if (!fileType) return <File className="w-8 h-8 text-gray-400" />;

    const type = fileType.toLowerCase();
    if (type.includes("image")) {
      return <Image className="w-8 h-8 text-blue-500" />;
    } else if (type.includes("pdf") || type.includes("document")) {
      return <FileText className="w-8 h-8 text-red-500" />;
    }
    return <File className="w-8 h-8 text-gray-400" />;
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return "N/A";
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  const calculateStats = () => {
    const totalFiles = assets.length;
    const totalStorage = assets.reduce(
      (sum, asset) => sum + (asset.file_size || 0),
      0,
    );

    const typeCount: { [key: string]: number } = {};
    assets.forEach((asset) => {
      const type = asset.type || "Unknown";
      typeCount[type] = (typeCount[type] || 0) + 1;
    });

    let mostUsedType = "None";
    let maxCount = 0;
    Object.entries(typeCount).forEach(([type, count]) => {
      if (count > maxCount) {
        maxCount = count;
        mostUsedType = type;
      }
    });

    const folderCount = assetGroups.length;

    return {
      totalFiles,
      totalStorage,
      folderCount,
      mostUsedType,
    };
  };

  const stats = calculateStats();

  if (loading) {
    return <SectionLoader />;
  }

  const activeGroup = assetGroups.find((g) => g.id === activeFolderId);

  const generalAssets = sortedAssets.filter((a) => !assetGroupId(a));

  // Sort folders: folders with assets first, then empty folders
  const sortedAssetGroups = [...assetGroups].sort((a, b) => {
    const aHasAssets = assets.some((asset) => assetGroupId(asset) === a.id);
    const bHasAssets = assets.some((asset) => assetGroupId(asset) === b.id);

    // Folders with assets come first
    if (aHasAssets && !bHasAssets) return -1;
    if (!aHasAssets && bHasAssets) return 1;

    // If both have assets or both are empty, sort by name
    return a.name.localeCompare(b.name);
  });

  const showFolders = !activeFolderId && !searchQuery;
  const hasGeneralAssets = generalAssets.length > 0;
  const hasFolders = assetGroups.length > 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {activeFolderId && activeGroup ? (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setActiveFolderId(null)}
            >
              <ArrowLeft className="w-5 h-5 text-gray-600" />
            </Button>
            <h2 className="text-xl font-semibold text-gray-900">
              {activeGroup.name}
            </h2>
          </div>
          {permissions?.canEdit && (
            <div>
              <Button
                onClick={() => openUploadModal(activeFolderId)}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                Upload to this folder
              </Button>
            </div>
          )}
        </div>
      ) : (
        <AssetsHeader
          assetsCount={assets.length}
          onNewFolder={() => setShowFolderModal(true)}
          onUpload={() => openUploadModal(null)}
          permissions={permissions}
        />
      )}

      {!activeFolderId && (
        <StatsCards stats={stats} formatFileSize={formatFileSize} />
      )}

      {!activeFolderId && (
        <SearchAndFilter
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          currentSort={currentSort}
          onSortChange={setCurrentSort}
          activeFilters={activeFilters}
          onFilterChange={setActiveFilters}
        />
      )}

      <div className="space-y-8">
        {activeFolderId ? (
          <AssetSection
            title={`${activeGroup?.name || "Folder"} Assets`}
            assets={sortedAssets}
            onUpload={() => openUploadModal(activeFolderId)}
            getFileIcon={getFileIcon}
            formatFileSize={formatFileSize}
            formatDate={formatDate}
            handleDownloadAsset={handleDownloadAsset}
            handleDeleteAsset={confirmDeleteAsset}
            handleRenameAsset={handleRenameAsset}
            selectedAssets={selectedAssets}
            toggleAssetSelection={toggleAssetSelection}
            permissions={permissions}
          />
        ) : (
          <>
            {/* Combined Grid: Folders + Individual Assets */}
            {(hasFolders || hasGeneralAssets) && (
              <div className="mb-8">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {/* Render Folders */}
                  {sortedAssetGroups.map((group) => {
                    const folderAssets = sortedAssets.filter(
                      (a) => assetGroupId(a) === group.id,
                    );

                    return (
                      <FolderCard
                        key={group.id}
                        group={group}
                        assets={folderAssets}
                        onDelete={() => confirmDeleteFolder(group.id)}
                        onClick={() => setActiveFolderId(group.id)}
                        getFileIcon={getFileIcon}
                        formatFileSize={formatFileSize}
                        formatDate={formatDate}
                        handleDownloadAsset={handleDownloadAsset}
                        handlePreviewAsset={handlePreviewAsset}
                        handleDeleteAsset={confirmDeleteAsset}
                        selectedAssets={selectedAssets}
                        toggleAssetSelection={toggleAssetSelection}
                        permissions={permissions}
                      />
                    );
                  })}

                  {/* Render Individual Assets (without folders) as Cards */}
                  {generalAssets.map((asset) => (
                    <IndividualAssetCard
                      key={asset.id}
                      asset={asset}
                      getFileIcon={getFileIcon}
                      formatFileSize={formatFileSize}
                      formatDate={formatDate}
                      handleDownloadAsset={handleDownloadAsset}
                      handlePreviewAsset={handlePreviewAsset}
                      handleDeleteAsset={confirmDeleteAsset}
                      handleRenameAsset={handleRenameAsset}
                      selectedAssets={selectedAssets}
                      toggleAssetSelection={toggleAssetSelection}
                      permissions={permissions}
                    />
                  ))}
                </div>
              </div>
            )}

            {!hasFolders && !hasGeneralAssets && (
              <div className="bg-white border border-gray-200 rounded-lg p-12">
                <div className="flex flex-col items-center justify-center">
                  <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                    <Image className="w-8 h-8 text-gray-400" />
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">
                    No assets yet
                  </h3>
                  <p className="text-sm text-gray-500 mb-6 text-center max-w-md">
                    Create folders and upload files to organize your event
                    assets.
                  </p>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <UploadModal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onUpload={(files, onProgress) =>
          processUploads(files, uploadTargetFolderId, onProgress)
        }
      />

      <CreateFolderModal
        isOpen={showFolderModal}
        onClose={setShowFolderModal}
        folderForm={folderForm}
        setFolderForm={setFolderForm}
        handleCreateFolder={handleCreateFolder}
        isCreatingFolder={isCreatingFolder}
      />

      <DeleteConfirmationModal
        isOpen={deleteModal.isOpen}
        onClose={() => setDeleteModal((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={handlePerformDelete}
        title={deleteModal.title}
        description={deleteModal.description}
        isLoading={isDeleting}
      />

      <MediaPreviewModal
        isOpen={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        assets={assets}
        currentAssetId={previewAssetId}
        handleDownloadAsset={handleDownloadAsset}
      />
    </div>
  );
}
