// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import useSWR from "swr";
import { Mail, Eye } from "lucide-react";
import { ButtonLoader } from "@/components/ui/loader";
import { apiClient } from "@/lib/apiClient";
import TemplateEditor from "@/components/email-templates/template-editor";
import VariablePicker from "@/components/email-templates/variable-picker";
import TemplatePreview from "@/components/email-templates/template-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import toast from "react-hot-toast";

export const EMPTY_TEMPLATE_FORM = {
  name: "",
  category: "lead",
  trigger_type: "",
  subject: "",
  body_html: "",
  body_text: "",
  is_active: true,
  triggers: [],
  internal_cc: "",
  selected_members: [],
};

function normalizeTemplatesList(templatesData) {
  return Array.isArray(templatesData)
    ? templatesData
    : templatesData?.results || [];
}

export function findTemplateForTrigger(templates, triggerType) {
  if (!triggerType) return null;
  const matches = templates.filter(
    (template) =>
      template?.is_active !== false &&
      (template.triggers || []).some(
        (trigger) => trigger.trigger_type === triggerType,
      ),
  );
  if (!matches.length) return null;
  return matches.find((template) => !template.is_default) || matches[0];
}

export function uniquifyTemplateName(baseName, templates, { excludeId = null } = {}) {
  const trimmed = (baseName || "").trim();
  if (!trimmed) return trimmed;

  const taken = new Set(
    templates
      .filter((template) => !excludeId || template.id !== excludeId)
      .map((template) => template.name),
  );
  if (!taken.has(trimmed)) return trimmed;

  let suffix = 2;
  while (taken.has(`${trimmed} (${suffix})`)) {
    suffix += 1;
  }
  return `${trimmed} (${suffix})`;
}

export function templateToFormData(template, { duplicate = false } = {}) {
  const mainTrigger = template.triggers?.[0];
  const internalCcSource = mainTrigger?.conditions?.internal_cc;
  const internalCc = Array.isArray(internalCcSource)
    ? internalCcSource.join(", ")
    : typeof internalCcSource === "string"
      ? internalCcSource
      : "";

  return {
    name: duplicate ? `${template.name} (Copy)` : template.name,
    category: template.category,
    trigger_type: mainTrigger?.trigger_type || "",
    subject: template.subject,
    body_html: template.body_html,
    body_text: template.body_text || "",
    is_active: duplicate ? true : template.is_active,
    triggers: duplicate
      ? []
      : template.triggers?.map((t) => ({
          trigger_type: t.trigger_type,
          delay_minutes: t.delay_minutes,
          is_enabled: t.is_enabled,
          conditions: t.conditions || {},
        })) || [],
    internal_cc: duplicate ? "" : internalCc,
    selected_members: mainTrigger?.conditions?.selected_members || [],
  };
}

interface EmailTemplateEditorSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId?: string;
  /** Existing template for edit mode */
  template?: any | null;
  /** Prefill values for create / duplicate */
  initialValues?: Partial<typeof EMPTY_TEMPLATE_FORM> | null;
  /** Hide category selector and keep lead/event fixed */
  lockCategory?: boolean;
  /** When set, only these trigger types appear (e.g. external lead_created). */
  allowedTriggerTypes?: string[] | null;
  /** Hide trigger selector (use initialValues / existing template trigger). */
  lockTrigger?: boolean;
  /** When opened from event follow-up settings, mirror event active/paused state */
  eventFollowupContext?: {
    enabled: boolean;
    onEnabledChange?: (enabled: boolean) => void;
    label?: string;
  } | null;
  onSuccess?: (savedTemplate: any) => void;
}

export function EmailTemplateEditorSheet({
  open,
  onOpenChange,
  workspaceId,
  template = null,
  initialValues = null,
  lockCategory = false,
  allowedTriggerTypes = null,
  lockTrigger = false,
  eventFollowupContext = null,
  onSuccess,
}: EmailTemplateEditorSheetProps) {
  const [formData, setFormData] = useState({ ...EMPTY_TEMPLATE_FORM });
  const [eventFollowupEnabled, setEventFollowupEnabled] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState(null);
  const [matchedTemplateId, setMatchedTemplateId] = useState(null);
  const editorRef = useRef(null);
  const [editorMode, setEditorMode] = useState("rich");

  const effectiveTemplateId = template?.id ?? matchedTemplateId;
  const isEditMode = Boolean(effectiveTemplateId);

  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());

  const { data: variablesData } = useSWR(
    workspaceId && formData.category && open
      ? `email-variables-${formData.category}`
      : null,
    () => apiClient.getEmailTemplateVariables(workspaceId, formData.category),
  );

  const { data: triggersData } = useSWR(
    workspaceId && open ? `email-triggers-${workspaceId}` : null,
    () => apiClient.getEmailTemplateTriggers(workspaceId),
  );

  const { data: templatesData } = useSWR(
    workspaceId && open ? `email-templates-all-${workspaceId}` : null,
    () => apiClient.getEmailTemplates(workspaceId),
  );

  const workspaceTemplates = normalizeTemplatesList(templatesData);

  const { data: workspaceMembersData } = useSWR(
    workspaceId && open ? `workspace-members-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const availableVariables = variablesData?.variables || [];
  const availableTriggers = (triggersData?.[formData.category]?.triggers || []).filter(
    (trigger) =>
      !allowedTriggerTypes?.length ||
      allowedTriggerTypes.includes(trigger.value),
  );

  useEffect(() => {
    if (!open) {
      setMatchedTemplateId(null);
      return;
    }
    if (eventFollowupContext) {
      setEventFollowupEnabled(eventFollowupContext.enabled);
    }
    if (template) {
      setMatchedTemplateId(null);
      setFormData(templateToFormData(template));
      return;
    }

    setMatchedTemplateId(null);
    setFormData({
      ...EMPTY_TEMPLATE_FORM,
      ...initialValues,
    });

    const triggerType = (initialValues?.trigger_type || "").trim();
    if (triggerType && workspaceId && !initialValues?.body_html) {
      apiClient
        .getEmailTemplateDefaultContent(workspaceId, triggerType)
        .then((defaultContent) => {
          setFormData((prev) => ({
            ...prev,
            subject: defaultContent.subject || prev.subject,
            body_html: defaultContent.body_html || prev.body_html,
          }));
        })
        .catch((error) => {
          console.error("Failed to fetch default content:", error);
        });
    }
  }, [open, template, initialValues, workspaceId, eventFollowupContext?.enabled]);

  useEffect(() => {
    if (open) setEditorMode("rich");
  }, [open]);

  const insertVariable = (variable) => {
    const placeholder = `{${variable.key}}`;
    if (editorRef.current) {
      editorRef.current.insertContent(placeholder);
    } else {
      setFormData((prev) => ({
        ...prev,
        body_html: prev.body_html + placeholder,
      }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) {
      toast.error("Workspace not found");
      return;
    }
    if (!formData.category) {
      toast.error("Please select a template category");
      return;
    }
    if (!formData.trigger_type) {
      toast.error("Please select a trigger type");
      return;
    }
    if (!formData.name.trim()) {
      toast.error("Please enter a template name");
      return;
    }
    if (!formData.subject.trim()) {
      toast.error("Please enter a subject line");
      return;
    }
    if (!formData.body_html.trim()) {
      toast.error("Please enter email content");
      return;
    }

    setIsSubmitting(true);
    try {
      const internalCcList =
        formData.trigger_type === "lead_created_internal"
          ? (formData.internal_cc || "")
              .split(",")
              .map((s) => s.trim())
              .filter((s) => s && /.+@.+\..+/.test(s))
          : [];

      const submitData = {
        ...formData,
        triggers: formData.trigger_type
          ? [
              {
                trigger_type: formData.trigger_type,
                delay_minutes: 0,
                is_enabled: true,
                conditions:
                  formData.trigger_type === "lead_created_internal"
                    ? {
                        internal_cc: internalCcList,
                        selected_members: formData.selected_members,
                      }
                    : {},
              },
            ]
          : [],
      };

      let savedTemplate;
      if (isEditMode && effectiveTemplateId) {
        savedTemplate = await apiClient.updateEmailTemplate(
          workspaceId,
          effectiveTemplateId,
          submitData,
        );
        toast.success("Template updated successfully");
      } else {
        savedTemplate = await apiClient.createEmailTemplate(
          workspaceId,
          submitData,
        );
        toast.success("Template created successfully");
      }

      onSuccess?.({
        ...savedTemplate,
        trigger_type: formData.trigger_type,
        ...(eventFollowupContext
          ? { event_followup_enabled: eventFollowupEnabled }
          : {}),
      });
      onOpenChange(false);
    } catch (err) {
      const message = err.message || "Failed to save template";
      if (/already exists/i.test(message)) {
        toast.error(
          `${message} Choose a different name or edit the existing template.`,
        );
      } else {
        toast.error(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-2xl overflow-y-auto"
        >
          <SheetHeader>
            <SheetTitle>
              {isEditMode ? "Edit Template" : "Create New Template"}
            </SheetTitle>
            <SheetDescription>
              {isEditMode
                ? "Update your email template settings and content."
                : "Create a new email template with dynamic variables."}
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={handleSubmit} className="space-y-6 mt-6">
            {eventFollowupContext ? (
              <div className="flex items-center justify-between gap-4 rounded-lg border border-[#e5e7eb] bg-gray-50 px-4 py-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium text-gray-900">
                    {eventFollowupContext.label || "Event follow-up"}
                  </p>
                  <p className="text-xs text-gray-500">
                    {eventFollowupEnabled
                      ? "This email will send when a lead is captured at this event."
                      : "Paused for this event — the template saves but won't send until active."}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="text-xs font-medium text-gray-500">
                    {eventFollowupEnabled ? "Active for event" : "Paused for event"}
                  </span>
                  <Switch
                    checked={eventFollowupEnabled}
                    onCheckedChange={(checked) => {
                      const next = checked === true;
                      setEventFollowupEnabled(next);
                      eventFollowupContext.onEnabledChange?.(next);
                    }}
                    aria-label="Event follow-up active for this event"
                  />
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="template-name">Template name</Label>
                {!eventFollowupContext ? (
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={formData.is_active}
                      onCheckedChange={(checked) =>
                        setFormData({ ...formData, is_active: checked })
                      }
                    />
                    <span className="text-sm font-medium">
                      {formData.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                ) : null}
              </div>
              <Input
                id="template-name"
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
                placeholder="e.g., Summer sale — lead thank you"
                required
              />
            </div>

            <div className="space-y-4">
              {!lockCategory && (
                <>
                  <Label htmlFor="category">Template Type</Label>
                  <Select
                    value={formData.category}
                    onValueChange={(value) => {
                      setFormData({
                        ...formData,
                        category: value,
                        trigger_type: "",
                        subject: "",
                        body_html: "",
                      });
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select category..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="event">Event Templates</SelectItem>
                      <SelectItem value="lead">Lead Templates</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              )}

              {formData.category && availableTriggers.length > 0 && !lockTrigger && (
                <Select
                  value={formData.trigger_type || undefined}
                  onValueChange={async (value) => {
                    const triggerType = (value || "").trim();
                    if (!triggerType) return;

                    const triggerLabel =
                      availableTriggers.find((t) => t.value === triggerType)
                        ?.label || triggerType;
                    const keepName = (formData.name || "").trim().length > 0;

                    if (!template) {
                      const existingTemplate = findTemplateForTrigger(
                        workspaceTemplates,
                        triggerType,
                      );
                      if (existingTemplate) {
                        setMatchedTemplateId(existingTemplate.id);
                        setFormData(templateToFormData(existingTemplate));
                        return;
                      }
                      setMatchedTemplateId(null);
                    }

                    try {
                      const defaultContent =
                        await apiClient.getEmailTemplateDefaultContent(
                          workspaceId,
                          triggerType,
                        );
                      setFormData({
                        ...formData,
                        trigger_type: triggerType,
                        name: keepName
                          ? formData.name
                          : uniquifyTemplateName(
                              triggerLabel,
                              workspaceTemplates,
                              {
                                excludeId: effectiveTemplateId,
                              },
                            ),
                        subject: defaultContent.subject || "",
                        body_html: defaultContent.body_html || "",
                      });
                    } catch (error) {
                      console.error("Failed to fetch default content:", error);
                      setFormData({
                        ...formData,
                        trigger_type: triggerType,
                        name: keepName
                          ? formData.name
                          : uniquifyTemplateName(
                              triggerLabel,
                              workspaceTemplates,
                              {
                                excludeId: effectiveTemplateId,
                              },
                            ),
                      });
                    }
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select trigger type..." />
                  </SelectTrigger>
                  <SelectContent>
                    {availableTriggers.map((trigger) => (
                      <SelectItem key={trigger.value} value={trigger.value}>
                        {trigger.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {formData.trigger_type && (
              <>
                <div className="space-y-4 p-4 bg-muted/30 rounded-lg border">
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">To</Label>
                    <div className="flex items-center gap-2 text-sm">
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <span>
                        {formData.trigger_type === "lead_created_internal"
                          ? formData.selected_members?.length
                            ? workspaceMembersData
                                ?.filter((member: any) =>
                                  formData.selected_members.includes(
                                    member.user,
                                  ),
                                )
                                .map(
                                  (member: any) =>
                                    member.user_name || member.user_email,
                                )
                                .join(", ")
                            : "No team members selected"
                          : formData.category === "lead"
                            ? "{lead_email}"
                            : "Recipient email"}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">
                      From
                    </Label>
                    <div className="flex items-center gap-2 text-sm">
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <span>
                        {userProfile?.user?.name || "Event Organizer"} &lt;
                        {userProfile?.user?.email || "organizer@company.com"}
                        &gt;
                      </span>
                    </div>
                  </div>
                  {formData.trigger_type === "lead_created_internal" && (
                    <div className="space-y-2">
                      <Label>Select Team Members</Label>
                      <div className="border rounded-md p-3 max-h-52 overflow-y-auto space-y-2">
                        {workspaceMembersData?.map((member: any) => (
                          <label
                            key={member.user}
                            className="flex items-center gap-2"
                          >
                            <input
                              type="checkbox"
                              checked={formData.selected_members.includes(
                                member.user,
                              )}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setFormData({
                                    ...formData,
                                    selected_members: [
                                      ...formData.selected_members,
                                      member.user,
                                    ],
                                  });
                                } else {
                                  setFormData({
                                    ...formData,
                                    selected_members:
                                      formData.selected_members.filter(
                                        (id: string) => id !== member.user,
                                      ),
                                  });
                                }
                              }}
                            />
                            <span className="text-sm">
                              {member.user_name || member.user_email} (
                              {member.user_email})
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="subject">Subject</Label>
                  <Input
                    id="subject"
                    value={formData.subject}
                    onChange={(e) =>
                      setFormData({ ...formData, subject: e.target.value })
                    }
                    placeholder="e.g., You're registered for {event_name}!"
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    Use {"{variable_name}"} for dynamic content
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Body</Label>
                    <VariablePicker
                      variables={availableVariables}
                      onSelect={insertVariable}
                    />
                  </div>
                  <TemplateEditor
                    ref={editorRef}
                    content={formData.body_html}
                    variables={availableVariables}
                    onChange={(html) =>
                      setFormData({ ...formData, body_html: html })
                    }
                    placeholder="Write your email content here..."
                    mode={editorMode}
                    onModeChange={setEditorMode}
                  />
                  <p className="text-xs text-muted-foreground">
                    Use the variable picker above to insert dynamic placeholders
                  </p>
                </div>
              </>
            )}

            <SheetFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setPreviewTemplate({
                    ...template,
                    name: formData.name || "New Template",
                    subject: formData.subject,
                    body_html: formData.body_html,
                    body_text: formData.body_text,
                  });
                  setIsPreviewOpen(true);
                }}
                disabled={!formData.body_html}
              >
                <Eye className="h-4 w-4 mr-2" />
                Preview
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {isSubmitting ? (
                  <>
                    <ButtonLoader className="mr-2" />
                    Saving...
                  </>
                ) : template ? (
                  "Update Template"
                ) : (
                  "Create Template"
                )}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      <TemplatePreview
        template={previewTemplate}
        workspaceId={workspaceId}
        isOpen={isPreviewOpen}
        onClose={() => {
          setIsPreviewOpen(false);
          setPreviewTemplate(null);
        }}
      />
    </>
  );
}
