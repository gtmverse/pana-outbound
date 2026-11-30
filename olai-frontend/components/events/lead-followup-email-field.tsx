// @ts-nocheck
import { Pencil, Plus } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TooltipProvider,
} from "@/components/ui/tooltip";
import {
  EVENT_FORM_LABEL_CLASS,
  EventFormHint,
} from "@/components/events/event-form-ui";
import { cn } from "@/lib/utils";

export const WORKSPACE_DEFAULT = "__workspace_default__";

export function LeadFollowupEmailField({
  icon,
  title,
  description,
  value,
  onChange,
  options,
  enabled: _enabled,
  onEnabledChange: _onEnabledChange,
  onCreateTemplate,
  onEditSelectedTemplate,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  value: string;
  onChange: (value: string) => void;
  options: any[];
  enabled?: boolean;
  onEnabledChange?: (enabled: boolean) => void;
  onCreateTemplate?: () => void;
  onEditSelectedTemplate?: () => void;
  className?: string;
}) {
  const isWorkspaceDefault = value === WORKSPACE_DEFAULT;
  const selectedTemplate = isWorkspaceDefault
    ? null
    : options.find((t) => String(t.id) === value);
  const workspaceDefaultTemplate =
    options.find((t) => t.is_default) || options[0] || null;
  const templateToEdit = selectedTemplate || workspaceDefaultTemplate;
  const canEdit =
    Boolean(templateToEdit && onEditSelectedTemplate);
  const showActions = onCreateTemplate || canEdit;

  return (
    <TooltipProvider delayDuration={200}>
      <div
        className={cn(
          "flex flex-col gap-3 rounded-lg border border-[#e5e7eb] bg-white p-4",
          className,
        )}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {icon}
            <Label className={cn(EVENT_FORM_LABEL_CLASS, "mb-0")}>{title}</Label>
            {description ? <EventFormHint content={description} /> : null}
          </div>

          {showActions ? (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
              {onCreateTemplate ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 border-dashed px-2 text-xs text-gray-600"
                  onClick={onCreateTemplate}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New
                </Button>
              ) : null}
              {canEdit ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-gray-600"
                  onClick={onEditSelectedTemplate}
                  title={
                    isWorkspaceDefault
                      ? `Edit workspace default (${templateToEdit?.name || "template"})`
                      : `Edit ${templateToEdit?.name || "template"}`
                  }
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        <Select value={value} onValueChange={onChange}>
          <SelectTrigger className="h-9 w-full text-sm">
            <SelectValue placeholder="Workspace default" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={WORKSPACE_DEFAULT}>Workspace default</SelectItem>
            {options.map((t: any) => (
              <SelectItem key={t.id} value={String(t.id)}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </TooltipProvider>
  );
}
