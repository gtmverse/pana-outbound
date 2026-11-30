import { useState } from "react";
import { LayoutTemplate, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import FieldPalette from "@/components/forms/FieldPalette";
import { FormEditorAiPanel } from "@/components/forms/FormEditorAiPanel";
import type { FieldType, FormData } from "@/components/forms/field-types";

type LeftSidebarTab = "fields" | "ai";

type FormEditorLeftSidebarProps = {
  workspaceId: string;
  formId: string;
  aiAvailable: boolean;
  onAddField: (type: FieldType) => void;
  onFormUpdated: (form: FormData) => void;
};

export function FormEditorLeftSidebar({
  workspaceId,
  formId,
  aiAvailable,
  onAddField,
  onFormUpdated,
}: FormEditorLeftSidebarProps) {
  const [activeTab, setActiveTab] = useState<LeftSidebarTab>("fields");

  return (
    <div className="flex h-full min-h-0 w-72 shrink-0 flex-col border-r border-gray-200 bg-white">
      <div className="shrink-0 border-b border-gray-200 p-2">
        <div className="flex gap-1 rounded-lg bg-gray-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("fields")}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium transition-colors",
              activeTab === "fields"
                ? "bg-white text-gray-900 shadow-sm"
                : "text-gray-500 hover:text-gray-700",
            )}
          >
            <LayoutTemplate className="h-3.5 w-3.5" />
            Fields
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("ai")}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium transition-colors",
              activeTab === "ai"
                ? "bg-white text-gray-900 shadow-sm"
                : "text-gray-500 hover:text-gray-700",
              !aiAvailable && "opacity-60",
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Assistant
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        <div className={cn("flex-1 min-h-0", activeTab === "fields" ? "block" : "hidden")}>
          <FieldPalette embedded onAdd={onAddField} />
        </div>
        <div className={cn("flex-1 min-h-0", activeTab === "ai" ? "flex flex-col" : "hidden")}>
          <FormEditorAiPanel
            embedded
            workspaceId={workspaceId}
            formId={formId}
            aiAvailable={aiAvailable}
            onFormUpdated={onFormUpdated}
          />
        </div>
      </div>
    </div>
  );
}
