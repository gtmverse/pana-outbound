import { useRouter } from "next/router";
import { workspacePath } from "@/lib/workspacePath";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { Button } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { ChevronRight, Menu } from "lucide-react";

interface EventHeaderProps {
  eventName?: string;
  isEditing?: boolean;
  onSave?: () => void;
  loading?: boolean;
}

export function EventHeader({
  eventName = "New Event",
  isEditing = false,
  onSave,
  loading = false,
}: EventHeaderProps) {
  const router = useRouter();
  const ws = useWorkspaceId();

  return (
    <div className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-6 sticky top-0 z-40">
      {/* Left Section */}
      <div className="flex items-center gap-4">
        {/* Sidebar Toggle */}
        <SidebarTrigger />

        {/* Vertical Separator */}
        <div className="h-4 w-px bg-gray-300" />

        {/* Breadcrumb */}
        <div className="flex items-center gap-2">
          <button
            onClick={() =>
              ws && router.push(workspacePath(ws, "/events"))
            }
            className="text-[16px] text-gray-600 hover:text-gray-900 transition-colors"
          >
            Events
          </button>
          <ChevronRight className="size-4 text-gray-400" />
          <span className="text-[16px] font-medium text-gray-900">
            {isEditing ? eventName || "Untitled Event" : "New Event"}
          </span>
        </div>
      </div>

      {/* Right Section - Action Buttons */}
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            ws && router.push(workspacePath(ws, "/events"))
          }
          className="px-3 py-2 h-9 text-sm font-medium text-gray-600 border-gray-300 hover:bg-gray-50"
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={onSave}
          disabled={loading}
          className="h-9 px-3 py-2 text-sm font-medium text-primary-foreground bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading
            ? isEditing
              ? "Saving..."
              : "Creating..."
            : isEditing
            ? "Save Changes"
            : "Create Event"}
        </Button>
      </div>
    </div>
  );
}
