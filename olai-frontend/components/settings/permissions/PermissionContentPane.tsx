// @ts-nocheck
import { CATEGORIES } from "./metadata";
import { PermissionSwitchGroup } from "./PermissionSwitchGroup";
import { isSubtreeFullAccess } from "./helpers";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface PermissionContentPaneProps {
  activeKey: string;
  templateData: Record<string, any>;
  draft: Record<string, any>;
  onToggle: (key: string, val: boolean) => void;
  onFullAccess: (subtreePrefix: string, val: boolean) => void;
  readOnly?: boolean;
  className?: string;
}

function resolveActiveCategory(activeKey: string) {
  if (activeKey.startsWith("event_scoped.")) {
    const eventCat = CATEGORIES.find((c) => c.key === "event");
    const subMeta = eventCat?.submodules?.find((s) => s.key === activeKey);
    return {
      label: subMeta?.label || activeKey,
      description: subMeta?.description || "",
      moduleKey: activeKey,
    };
  }
  const cat = CATEGORIES.find((c) => c.key === activeKey);
  if (!cat) return null;
  return {
    label: cat.label,
    description: cat.description,
    moduleKey: activeKey,
  };
}

export function PermissionContentPane({
  activeKey,
  templateData,
  draft,
  onToggle,
  onFullAccess,
  readOnly = false,
  className,
}: PermissionContentPaneProps) {
  const resolved = resolveActiveCategory(activeKey);

  if (!resolved) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-gray-400">
        Select a module from the sidebar.
      </div>
    );
  }

  const { label, description, moduleKey } = resolved;
  const isFullAccess = isSubtreeFullAccess(draft, templateData, moduleKey);

  return (
    <div className={cn("flex min-w-0 flex-1 flex-col overflow-hidden bg-white", className)}>
      <div className="shrink-0 border-b border-gray-200 px-6 py-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">{label}</h3>
            <p className="mt-0.5 text-sm text-gray-500">{description}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Label
              htmlFor={`full-access-${moduleKey}`}
              className="text-xs font-medium text-gray-500"
            >
              Full access
            </Label>
            <Switch
              id={`full-access-${moduleKey}`}
              checked={isFullAccess}
              onCheckedChange={(val) => onFullAccess(moduleKey, val)}
              disabled={readOnly}
            />
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <PermissionSwitchGroup
          moduleKey={moduleKey}
          draft={draft}
          onToggle={onToggle}
          disabled={readOnly}
        />
      </div>
    </div>
  );
}
