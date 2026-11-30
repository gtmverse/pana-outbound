// @ts-nocheck
import { useMemo } from "react";
import useSWR from "swr";
import Link from "next/link";
import { Mail, Users, ExternalLink } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { EmailTemplateEditorSheet } from "@/components/email-templates/email-template-editor-sheet";
import { EventFormSection } from "@/components/events/event-form-ui";
import {
  LeadFollowupEmailField,
  WORKSPACE_DEFAULT,
} from "@/components/events/lead-followup-email-field";
import { useLeadFollowupEmailEditor } from "@/components/events/use-lead-followup-email-editor";
import { InlineLoader } from "@/components/ui/loader";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";

interface FollowUpEmailsFormProps {
  formData: any;
  updateFormData: (updates: any) => void;
  workspaceId?: string;
}

/**
 * Create/Edit Event step: pick which templates the event uses when a lead is
 * captured. Mirrors the summary-page card so admins can configure up front
 * and still edit later.
 */
export function FollowUpEmailsForm({
  formData,
  updateFormData,
  workspaceId,
}: FollowUpEmailsFormProps) {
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

  const externalValue = formData.external_lead_template
    ? String(formData.external_lead_template)
    : WORKSPACE_DEFAULT;
  const internalValue = formData.internal_lead_template
    ? String(formData.internal_lead_template)
    : WORKSPACE_DEFAULT;
  const externalEnabled = formData.external_lead_email_enabled !== false;
  const internalEnabled = formData.internal_lead_email_enabled !== false;

  const handleChange = (field: string) => (value: string) => {
    updateFormData({
      [field]: value === WORKSPACE_DEFAULT ? null : value,
    });
  };

  const {
    isEditorOpen,
    editingTemplate,
    editorInitialValues,
    eventFollowupContext,
    manageTemplatesHref,
    openCreateTemplate,
    openEditTemplate,
    handleEditorOpenChange,
    handleTemplateSaved,
  } = useLeadFollowupEmailEditor({
    workspaceId,
    externalValue,
    internalValue,
    externalEnabled,
    internalEnabled,
    externalOptions,
    internalOptions,
    onExternalEnabledChange: (enabled) =>
      updateFormData({ external_lead_email_enabled: enabled }),
    onInternalEnabledChange: (enabled) =>
      updateFormData({ internal_lead_email_enabled: enabled }),
    onApplyUpdates: updateFormData,
  });

  return (
    <>
      <EventFormSection
        title="Lead follow-up emails"
        hint="Templates sent when a lead is captured for this event. Configure here on the event; GTM drips live under Campaigns → Sequences."
        headerAction={
          workspaceId ? (
            <div className="flex items-center gap-3">
              <Link
                href={workspacePath(workspaceId, "/settings/email-templates")}
                className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900"
                target="_blank"
                rel="noreferrer"
              >
                Manage templates
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : null
        }
      >
        {isLoading ? (
          <div className="flex items-center gap-2 py-2 text-sm text-gray-500">
            <InlineLoader />
            <span>Loading templates…</span>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <LeadFollowupEmailField
              icon={<Mail className="h-4 w-4 shrink-0 text-gray-500" />}
              title="External (to lead)"
              description="Sent to the lead when they are captured at this event."
              value={externalValue}
              onChange={handleChange("external_lead_template")}
              options={externalOptions}
              enabled={externalEnabled}
              onEnabledChange={(enabled) =>
                updateFormData({ external_lead_email_enabled: enabled })
              }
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
              value={internalValue}
              onChange={handleChange("internal_lead_template")}
              options={internalOptions}
              enabled={internalEnabled}
              onEnabledChange={(enabled) =>
                updateFormData({ internal_lead_email_enabled: enabled })
              }
              onCreateTemplate={
                canCreateTemplates
                  ? () => openCreateTemplate("internal", "lead_created_internal")
                  : undefined
              }
              onEditSelectedTemplate={() => openEditTemplate("internal")}
            />
          </div>
        )}
      </EventFormSection>

      {workspaceId && (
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
      )}
    </>
  );
}
