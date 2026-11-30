// @ts-nocheck
import { Eye, Plus, Pencil, Trash2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { getByPath } from "./helpers";
import { ACTIONS, type ActionKey } from "./metadata";

const ACTION_ICONS: Record<ActionKey, React.ElementType> = {
  read: Eye,
  create: Plus,
  edit: Pencil,
  delete: Trash2,
};

interface PermissionSwitchGroupProps {
  moduleKey: string;
  draft: Record<string, any>;
  onToggle: (key: string, val: boolean) => void;
  disabled?: boolean;
}

export function PermissionSwitchGroup({
  moduleKey,
  draft,
  onToggle,
  disabled,
}: PermissionSwitchGroupProps) {
  return (
    <div className="grid grid-cols-1 gap-3 px-6 py-4 sm:grid-cols-2">
      {ACTIONS.map((action) => {
        const fullKey = `${moduleKey}.${action.key}`;
        const checked = getByPath(draft, fullKey);
        const Icon = ACTION_ICONS[action.key];

        return (
          <div
            key={action.key}
            className={cn(
              "flex items-start justify-between gap-3 rounded-lg border border-gray-200 bg-white p-4 transition-colors",
              !disabled && "hover:bg-gray-50/80",
              disabled && "opacity-60",
            )}
          >
            <div className="flex min-w-0 gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-gray-100">
                <Icon className="h-4 w-4 text-gray-600" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900">
                  {action.label}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
                  {action.description}
                </p>
              </div>
            </div>
            <Switch
              checked={checked}
              onCheckedChange={(val) => onToggle(fullKey, val)}
              disabled={disabled}
              aria-label={`${action.label} permission`}
            />
          </div>
        );
      })}
    </div>
  );
}
