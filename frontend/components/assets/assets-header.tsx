// @ts-nocheck
import { Button } from "@/components/ui/button";
import { Folder, Upload, Plus } from "lucide-react";
import { EventTabToolbar } from "@/components/shared/record/record-tab-ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface HeaderProps {
  assetsCount: number;
  onNewFolder: () => void;
  onUpload: () => void;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
}

export function AssetsHeader({
  assetsCount,
  onNewFolder,
  onUpload,
  permissions,
}: HeaderProps) {
  return (
    <EventTabToolbar
      title={`Assets (${assetsCount})`}
      actions={
        permissions?.canCreate ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="gap-2">
                Add
                <Plus className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={onNewFolder} className="cursor-pointer">
                <Folder className="mr-2 h-4 w-4" />
                New folder
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onUpload} className="cursor-pointer">
                <Upload className="mr-2 h-4 w-4" />
                Upload file
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null
      }
    />
  );
}
