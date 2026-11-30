// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Check, ExternalLink, Mail, Users } from "lucide-react";
import Link from "next/link";
import apiClient from "@/lib/apiClient";
import { updateEvent } from "@/lib/eventsService";
import { workspacePath } from "@/lib/workspacePath";
import { Button } from "@/components/ui/button";
import { EmailTemplateEditorSheet } from "@/components/email-templates/email-template-editor-sheet";
import {
  LeadFollowupEmailField,
  WORKSPACE_DEFAULT,
} from "@/components/events/lead-followup-email-field";
import { useLeadFollowupEmailEditor } from "@/components/events/use-lead-followup-email-editor";
import { InlineLoader, ButtonLoader } from "@/components/ui/loader";
import {
  recordDetailCardClass,
  recordDetailCardHeaderClass,
} from "@/lib/record-detail-ui";
import { cn } from "@/lib/utils";
import { MailboxRequiredBanner } from "@/components/integrations/MailboxRequiredBanner";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";

interface EventLeadFollowupEmailsProps {
  event: any;
  workspaceId: string;
  onEventUpdated?: () => void;
}

/**
 * Per-event override card for lead follow-up emails on the event detail page.
 */
export default function EventLeadFollowupEmails({
  event,
  workspaceId,
  onEventUpdated,
}: EventLeadFollowupEmailsProps) {
  const initialExternal = event?.external_lead_template || WORKSPACE_DEFAULT;
  const initialInternal = event?.internal_lead_template || WORKSPACE_DEFAULT;
  const initialExternalEnabled = event?.external_lead_email_enabled !== false;
  const initialInternalEnabled = event?.internal_lead_email_enabled !== false;

  const [externalId, setExternalId] = useState<string>(initialExternal);
  const [internalId, setInternalId] = useState<string>(initialInternal);
  const [externalEnabled, setExternalEnabled] = useState(initialExternalEnabled);
  const [internalEnabled, setInternalEnabled] = useState(initialInternalEnabled);
  const [saving, setSaving] = useState(false);

  const { hasEmailTemplates } = useWorkspaceBilling(workspaceId);
  const canCreateTemplates = hasEmailTemplates();

  const { data: templatesData, isLoading } = useSWR(
    workspaceId ? `email-templates-${workspaceId}-lead` : null,
    () => apiClient.getEmailTemplates(workspaceId, "lead"),
  );

  const allLeadTemplates = Array.isArray(templatesData)
    ? templatesData
    : templatesData?.results || [];

  const { externalOptions, internalOptions } = useMemo(() => {
    const external: any[] = [];
    const internal: any[] = [];
    for (const t of allLeadTemplates) {
      if (!t?.is_active) continue;
      const triggerTypes = (t.triggers || []).map((x: any) => x.trigger_type);
      if (triggerTypes.includes("lead_created")) external.push(t);
      if (triggerTypes.includes("lead_created_internal")) internal.push(t);
    }
    return { externalOptions: external, internalOptions: internal };
  }, [allLeadTemplates]);

  const applyUpdates = (updates: Record<string, unknown>) => {
    if ("external_lead_template" in updates) {
      const id = updates.external_lead_template;
      setExternalId(id ? String(id) : WORKSPACE_DEFAULT);
    }
    if ("internal_lead_template" in updates) {
      const id = updates.internal_lead_template;
      setInternalId(id ? String(id) : WORKSPACE_DEFAULT);
    }
    if (typeof updates.external_lead_email_enabled === "boolean") {
      setExternalEnabled(updates.external_lead_email_enabled);
    }
    if (typeof updates.internal_lead_email_enabled === "boolean") {
      setInternalEnabled(updates.internal_lead_email_enabled);
    }
  };

  const {
    isEditorOpen,
    editingTemplate,
    editorInitialValues,
    eventFollowupContext,
    openCreateTemplate,
    openEditTemplate,
    handleEditorOpenChange,
    handleTemplateSaved,
  } = useLeadFollowupEmailEditor({
    workspaceId,
    externalValue: externalId,
    internalValue: internalId,
    externalEnabled,
    internalEnabled,
    externalOptions,
    internalOptions,
    onExternalEnabledChange: setExternalEnabled,
    onInternalEnabledChange: setInternalEnabled,
    onApplyUpdates: applyUpdates,
  });

  const isDirty =
    externalId !== initialExternal ||
    internalId !== initialInternal ||
    externalEnabled !== initialExternalEnabled ||
    internalEnabled !== initialInternalEnabled;

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateEvent(workspaceId, event.id, {
        external_lead_template:
          externalId === WORKSPACE_DEFAULT ? null : externalId,
        internal_lead_template:
          internalId === WORKSPACE_DEFAULT ? null : internalId,
        external_lead_email_enabled: externalEnabled,
        internal_lead_email_enabled: internalEnabled,
      });
      toast.success("Follow-up emails updated");
      onEventUpdated?.();
    } catch (err: any) {
      const msg =
        err?.payload?.external_lead_template?.[0] ||
        err?.payload?.internal_lead_template?.[0] ||
        err?.message ||
        "Failed to update follow-up emails";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={recordDetailCardClass}>
      <div
        className={cn(
          "flex items-center justify-between gap-4 px-4 py-3",
          recordDetailCardHeaderClass,
        )}
      >
        <h3 className="text-sm font-semibold text-gray-900">
          Follow-up emails
        </h3>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            href={workspacePath(workspaceId, "/settings/email-templates")}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8061FF] hover:underline"
          >
            Templates
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
          <InlineLoader />
          <span>Loading templates…</span>
        </div>
      ) : (
        <div className="flex flex-col gap-4 px-4 py-4">
          <MailboxRequiredBanner
            workspaceId={workspaceId}
            showWhen={externalEnabled}
            title="Mailbox required to email leads"
            description="External follow-up emails to leads are sent from your connected workspace mailbox. Connect one or these emails will not send."
          />
          <LeadFollowupEmailField
            icon={<Mail className="h-4 w-4 shrink-0 text-gray-500" />}
            title="External (to lead)"
            description="Sent to the lead when they are captured at this event."
            value={externalId}
            onChange={setExternalId}
            options={externalOptions}
            enabled={externalEnabled}
            onEnabledChange={setExternalEnabled}
            onCreateTemplate={
              canCreateTemplates
                ? () => openCreateTemplate("external", "lead_created")
                : undefined
            }
            onEditSelectedTemplate={() => openEditTemplate("external")}
          />
          <LeadFollowupEmailField
            icon={<Users className="h-4 w-4 shrink-0 text-gray-500" />}
            title="Internal (to team)"
            description="Notifies your team when a new lead is captured."
            value={internalId}
            onChange={setInternalId}
            options={internalOptions}
            enabled={internalEnabled}
            onEnabledChange={setInternalEnabled}
            onCreateTemplate={
              canCreateTemplates
                ? () => openCreateTemplate("internal", "lead_created_internal")
                : undefined
            }
            onEditSelectedTemplate={() => openEditTemplate("internal")}
          />
        </div>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-[rgb(242,239,237)] px-4 py-3">
        {!isDirty && !isLoading ? (
          <span className="inline-flex items-center gap-1 text-xs text-gray-500">
            <Check className="h-3.5 w-3.5 text-emerald-600" /> Saved
          </span>
        ) : null}
        <Button size="sm" onClick={handleSave} disabled={!isDirty || saving}>
          {saving ? <ButtonLoader /> : "Save"}
        </Button>
      </div>

      <EmailTemplateEditorSheet
        open={isEditorOpen}
        onOpenChange={handleEditorOpenChange}
        workspaceId={workspaceId}
        template={editingTemplate}
        initialValues={editorInitialValues}
        lockCategory
        eventFollowupContext={eventFollowupContext}
        onSuccess={handleTemplateSaved}
      />
    </div>
  );
}
