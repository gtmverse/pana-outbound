// @ts-nocheck
import { useState } from "react";
import { mutate } from "swr";
import { workspacePath } from "@/lib/workspacePath";
import { WORKSPACE_DEFAULT } from "@/components/events/lead-followup-email-field";

export type LeadFollowupEditorTarget = "external" | "internal" | null;

type UseLeadFollowupEmailEditorOptions = {
  workspaceId?: string;
  externalValue: string;
  internalValue: string;
  externalEnabled: boolean;
  internalEnabled: boolean;
  externalOptions: any[];
  internalOptions: any[];
  onExternalEnabledChange: (enabled: boolean) => void;
  onInternalEnabledChange: (enabled: boolean) => void;
  onApplyUpdates: (updates: Record<string, unknown>) => void;
};

export function useLeadFollowupEmailEditor({
  workspaceId,
  externalValue,
  internalValue,
  externalEnabled,
  internalEnabled,
  externalOptions,
  internalOptions,
  onExternalEnabledChange,
  onInternalEnabledChange,
  onApplyUpdates,
}: UseLeadFollowupEmailEditorOptions) {
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editorTarget, setEditorTarget] =
    useState<LeadFollowupEditorTarget>(null);
  const [editingTemplate, setEditingTemplate] = useState<any>(null);
  const [editorInitialValues, setEditorInitialValues] = useState<any>(null);

  const manageTemplatesHref = workspaceId
    ? workspacePath(workspaceId, "/settings/email-templates")
    : undefined;

  const openCreateTemplate = (
    target: LeadFollowupEditorTarget,
    triggerType: string,
  ) => {
    setEditorTarget(target);
    setEditingTemplate(null);
    setEditorInitialValues({
      category: "lead",
      trigger_type: triggerType,
    });
    setIsEditorOpen(true);
  };

  const resolveTemplateForEdit = (
    value: string,
    options: any[],
  ): any | null => {
    if (!value) return null;
    if (value === WORKSPACE_DEFAULT) {
      return options.find((t) => t.is_default) || options[0] || null;
    }
    return options.find((t) => String(t.id) === value) || null;
  };

  const openEditTemplate = (target: LeadFollowupEditorTarget) => {
    const value = target === "external" ? externalValue : internalValue;
    const options = target === "external" ? externalOptions : internalOptions;

    const template = resolveTemplateForEdit(value, options);
    if (!template) return;

    setEditorTarget(target);
    setEditingTemplate(template);
    setEditorInitialValues(null);
    setIsEditorOpen(true);
  };

  const handleEditorOpenChange = (open: boolean) => {
    setIsEditorOpen(open);
    if (!open) {
      setEditorTarget(null);
      setEditingTemplate(null);
      setEditorInitialValues(null);
    }
  };

  const eventFollowupContext =
    editorTarget === "external"
      ? {
          enabled: externalEnabled,
          label: "External (to lead)",
          onEnabledChange: onExternalEnabledChange,
        }
      : editorTarget === "internal"
        ? {
            enabled: internalEnabled,
            label: "Internal (to team)",
            onEnabledChange: onInternalEnabledChange,
          }
        : null;

  const handleTemplateSaved = async (savedTemplate: any) => {
    const triggerType =
      savedTemplate?.trigger_type ||
      savedTemplate?.triggers?.[0]?.trigger_type ||
      editingTemplate?.triggers?.[0]?.trigger_type ||
      editorInitialValues?.trigger_type;

    if (workspaceId) {
      await mutate(`email-templates-${workspaceId}-lead`);
    }

    const updates: Record<string, unknown> = {};
    const templateId = savedTemplate?.id;

    if (templateId && triggerType === "lead_created") {
      updates.external_lead_template = String(templateId);
    } else if (templateId && triggerType === "lead_created_internal") {
      updates.internal_lead_template = String(templateId);
    }

    if (editorTarget === "external" && typeof savedTemplate.event_followup_enabled === "boolean") {
      updates.external_lead_email_enabled = savedTemplate.event_followup_enabled;
    } else if (
      editorTarget === "internal" &&
      typeof savedTemplate.event_followup_enabled === "boolean"
    ) {
      updates.internal_lead_email_enabled = savedTemplate.event_followup_enabled;
    }

    if (Object.keys(updates).length) {
      onApplyUpdates(updates);
    }
  };

  return {
    isEditorOpen,
    editingTemplate,
    editorInitialValues,
    eventFollowupContext,
    manageTemplatesHref,
    openCreateTemplate,
    openEditTemplate,
    handleEditorOpenChange,
    handleTemplateSaved,
  };
}
