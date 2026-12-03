// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import apiClient from "@/lib/apiClient";
import useSWR, { useSWRConfig } from "swr";
import toast from "react-hot-toast";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

import { LeadBasicForm } from "@/components/leads/lead-basic-form";
import { LeadCompanyForm } from "@/components/leads/lead-company-form";
import { LeadQualificationForm } from "@/components/leads/lead-qualification-form";
import { LeadAdditionalForm } from "@/components/leads/lead-additional-form";
import { CustomFieldsSection } from "@/components/custom-fields/custom-fields-section";
import {
  LEAD_FORM_STEPS,
  LeadFormShell,
  LeadFormSectionWrapper,
  scrollToLeadFormSection,
} from "@/components/leads/lead-form-ui";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import { workspacePath } from "@/lib/workspacePath";
import { parseLeadScoreInput } from "@/lib/leadScore";
import { followUpPayload } from "@/lib/leadFieldOptions";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import {
  useFormPagePersistence,
  useRegisterFormSaveHandler,
} from "@/hooks/useFormPagePersistence";
import { loadFormDraft, buildFormDraftKey } from "@/lib/formDraftStorage";
import { captureProductEvent } from "@/lib/posthog-client";
import { getMeUserId } from "@/lib/meProfile";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";
import { contactsLimitReachedMessage, quotaEnforced } from "@/lib/planUsage";
import { PlanQuotaBanner } from "@/components/billing/PlanUpgradePanel";

export default function CreateLead() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspace = userData?.active_workspace;
  const workspaceId = workspace?.id;
  const currentUserId = getMeUserId(userData);
  const { defaultSlug } = useLeadStatuses(workspaceId);
  const { mutate: globalMutate } = useSWRConfig();
  const {
    isQuotaAtLimit,
    usage: planUsage,
    entitlements,
    billingLoaded,
    shiftUsage,
  } = useWorkspaceBilling(workspaceId);
  const contactsLimitReached =
    billingLoaded &&
    quotaEnforced(entitlements) &&
    isQuotaAtLimit("contacts");

  const [loading, setLoading] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [formData, setFormData] = useState({
    first_name: "",
    last_name: "",
    display_name: "",
    email: "",
    phone: "",
    company: "",
    job_title: "",
    website: "",
    linkedin_url: "",
    twitter_url: "",
    instagram_url: "",
    facebook_url: "",
    company_size: "",
    industry: "",
    annual_revenue: "",
    employee_count: "",
    event_interest_level: "",
    decision_maker: false,
    decision_role: "",
    department: "",
    tech_stack: "",
    interested_in: [] as string[],
    purchase_timeline: "",
    deal_budget_range: "",
    meeting_intent: "",
    customer_type: "",
    assigned_to_id: "",
    lead_score: null,
    status: "new",
    source: "manual",
    consent_given: false,
    notes: "",
    tags: [],
    next_follow_up_date: "",
    next_action: "",
    detailed_next_action: "",
    follow_up_reminder: "",
    preferred_contact_method: "email",
    custom_fields_data: {},
    photo_url: "",
  });

  const [errors, setErrors] = useState({});
  const [baseline, setBaseline] = useState(null);
  const initRef = useRef(false);

  useEffect(() => {
    if (!defaultSlug) return;
    setFormData((prev) =>
      prev.status === "new" ? { ...prev, status: defaultSlug } : prev,
    );
  }, [defaultSlug]);

  // Default assignee to the current user (still allows clearing to Unassigned).
  useEffect(() => {
    if (!currentUserId) return;
    setFormData((prev) =>
      prev.assigned_to_id === ""
        ? { ...prev, assigned_to_id: currentUserId }
        : prev,
    );
  }, [currentUserId]);

  const formReady = Boolean(router.isReady && workspaceId && defaultSlug);

  useEffect(() => {
    if (!formReady || initRef.current) return;
    initRef.current = true;

    const key = buildFormDraftKey(workspaceId, "lead", "new");
    const draft = loadFormDraft(key);
    if (draft?.data) {
      setFormData(draft.data);
      setBaseline(JSON.parse(JSON.stringify(draft.data)));
      toast.success("Restored unsaved draft");
      return;
    }

    window.requestAnimationFrame(() => {
      setFormData((current) => {
        const next =
          currentUserId && current.assigned_to_id === ""
            ? { ...current, assigned_to_id: currentUserId }
            : current;
        setBaseline(JSON.parse(JSON.stringify(next)));
        return next;
      });
    });
  }, [formReady, workspaceId, currentUserId]);

  const { clearDraft, requestLeave, guard, navigateAfterSave } = useFormPagePersistence({
    workspaceId,
    formType: "lead",
    entityId: "new",
    formData,
    baseline,
    ready: formReady,
    enableDraft: true,
    onRestore: undefined,
  });

  const updateFormData = (updates) => {
    setFormData((prev) => ({ ...prev, ...updates }));
    const fields = Object.keys(updates);
    if (fields.length > 0) {
      setErrors((prev) => {
        const next = { ...prev };
        fields.forEach((field) => delete next[field]);
        return next;
      });
    }
  };

  const { data: customFieldData } = useSWR(
    workspace?.id ? `custom-fields-lead` : null,
    () =>
      apiClient.get(`/v1/${workspace.id}/custom-fields/`, {
        params: { category: "lead" },
      }),
  );

  const customFieldDefinitions = Array.isArray(customFieldData)
    ? customFieldData
    : customFieldData?.results || [];

  const updateCustomFieldData = (name, value) => {
    setFormData((prev) => ({
      ...prev,
      custom_fields_data: {
        ...prev.custom_fields_data,
        [name]: value,
      },
    }));
  };

  const handleSubmit = async () => {
    if (contactsLimitReached) {
      toast.error(contactsLimitReachedMessage(planUsage?.contacts));
      return false;
    }

    const newErrors = {};
    // First name + company identify the lead (duplicate check); email is optional.
    const requiredFields = ["first_name", "company"];

    requiredFields.forEach((field) => {
      if (!String(formData[field] ?? "").trim()) {
        newErrors[field] = true;
      }
    });

    customFieldDefinitions.forEach((field) => {
      if (field.required) {
        const value = formData.custom_fields_data?.[field.name];
        let isValid = true;

        if (field.type === "checkbox") {
          isValid = value === true;
        } else if (field.type === "multi_select") {
          isValid = value && Array.isArray(value) && value.length > 0;
        } else {
          isValid =
            value !== "" && value !== null && value !== undefined;
        }

        if (!isValid) {
          newErrors[`custom_${field.name}`] = `${field.label} is required`;
        }
      }
    });

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);

      const missingFieldsForToast = requiredFields.filter((f) => newErrors[f]);
      if (missingFieldsForToast.length > 0) {
        const labels = missingFieldsForToast.map((f) => f.replace("_", " "));
        toast.error(
          `Please fill in all mandatory fields: ${labels.join(", ")}`,
          { id: "mandatory-fields-error" },
        );
      } else if (
        Object.keys(newErrors).some((key) => key.startsWith("custom_"))
      ) {
        toast.error("Please fill in all required custom fields");
      }

      if (
        newErrors.company ||
        newErrors.first_name ||
        newErrors.display_name
      ) {
        scrollToLeadFormSection(0);
      } else       if (newErrors.company) {
        scrollToLeadFormSection(1);
      }
      return false;
    }

    setLoading(true);
    try {
      const wsId = workspace?.id;
      if (!wsId) throw new Error("Workspace not found");

      const payload = {
        first_name: formData.first_name,
        last_name: formData.last_name,
        display_name: formData.display_name,
        email: formData.email,
        phone: formData.phone,
        company: formData.company,
        job_title: formData.job_title,
        website: formData.website,
        linkedin_url: formData.linkedin_url,
        twitter_url: formData.twitter_url,
        instagram_url: formData.instagram_url,
        facebook_url: formData.facebook_url,
        company_size: formData.company_size,
        industry: formData.industry,
        annual_revenue: formData.annual_revenue,
        employee_count: formData.employee_count
          ? parseInt(formData.employee_count)
          : null,
        event_interest_level: formData.event_interest_level,
        decision_maker: formData.decision_maker,
        decision_role: formData.decision_role || "",
        department: formData.department || "",
        tech_stack: formData.tech_stack || "",
        interested_in: Array.isArray(formData.interested_in)
          ? formData.interested_in
          : [],
        purchase_timeline: formData.purchase_timeline || null,
        deal_budget_range: formData.deal_budget_range || null,
        meeting_intent: formData.meeting_intent || null,
        customer_type: formData.customer_type || null,
        assigned_to_id: formData.assigned_to_id || null,
        lead_score: parseLeadScoreInput(formData.lead_score),
        status: formData.status,
        source: formData.source || "manual",
        consent_given: formData.consent_given,
        notes: formData.notes,
        tags: Array.isArray(formData.tags)
          ? formData.tags.map((tag) => ({
              tag_id: tag.tag_id,
              title: tag.title,
              color: tag.color,
            }))
          : [],
        ...followUpPayload(formData.next_follow_up_date),
        next_action: formData.next_action || "",
        detailed_next_action: formData.detailed_next_action || "",
        follow_up_reminder: formData.follow_up_reminder || "",
        preferred_contact_method: formData.preferred_contact_method,
        custom_fields_data: formData.custom_fields_data,
        ...(typeof formData.photo_url === "string" &&
        formData.photo_url.trim()
          ? { photo_url: formData.photo_url.trim() }
          : {}),
      };

      const result = await apiClient.tryPost(`/v1/${wsId}/leads/`, payload);
      if (!result.ok) {
        const error = result.error;
        toast.error(
          "Error creating lead: " + (error?.message || "Unknown error"),
        );
        return false;
      }

      if (globalMutate) {
        globalMutate(
          (key) =>
            Array.isArray(key) &&
            (key[0] === "individual-follow-ups" ||
              key[0] === "individual-follow-ups-summary"),
          undefined,
          { revalidate: true },
        );
      }

      const lead = result.data || {};
      // Second duplicate check: another lead already has this email. Nothing
      // was created or changed — open that lead.
      if (lead.duplicate === "email") {
        toast(lead.message || "A lead with this email already exists.", {
          icon: "ℹ️",
        });
        navigateAfterSave(
          workspacePath(wsId, `/leads/${lead.existing_lead_slug || lead.existing_lead_id}`),
        );
        return true;
      }
      if (lead.recaptured) {
        captureProductEvent("lead_created", {
          workspace_id: wsId,
          lead_id: lead.slug || lead.id || lead.existing_lead_id || undefined,
          recaptured: true,
        });
        toast.success(
          lead.message || "Lead already exists — capture logged.",
        );
        navigateAfterSave(
          workspacePath(wsId, `/leads/${lead.slug || lead.id || lead.existing_lead_slug || lead.existing_lead_id}`),
        );
        return true;
      }

      captureProductEvent("lead_created", {
        workspace_id: wsId,
        lead_id: lead.slug || lead.id || undefined,
        recaptured: false,
      });
      toast.success("Prospect created");
      void shiftUsage("contacts", 1);
      navigateAfterSave(workspacePath(wsId, "/leads"));
      return true;
    } catch (error: any) {
      toast.error("Error creating lead: " + (error?.message || "Unknown error"));
      return false;
    } finally {
      setLoading(false);
    }
  };

  const backHref = workspacePath(workspace?.id, "/leads");

  useRegisterFormSaveHandler(guard.registerSaveHandler, handleSubmit);

  return (
    <>
      <LeadFormShell
        title="Add prospect"
        steps={showMore ? LEAD_FORM_STEPS : LEAD_FORM_STEPS.slice(0, 1)}
        backHref={backHref}
        onBack={() => requestLeave(backHref)}
        onCancel={() => requestLeave(backHref)}
      submitLabel="Add prospect"
      loading={loading}
      submitDisabled={contactsLimitReached}
      onSubmit={handleSubmit}
    >
      {contactsLimitReached && workspaceId ? (
        <PlanQuotaBanner
          workspaceId={workspaceId}
          message={contactsLimitReachedMessage(planUsage?.contacts)}
        />
      ) : null}
      <LeadFormSectionWrapper id={0}>
        <LeadBasicForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspace?.id}
          errors={errors}
          quick={!showMore}
        />
      </LeadFormSectionWrapper>

      <button
        type="button"
        onClick={() => setShowMore((v) => !v)}
        className="flex w-full items-center justify-between rounded-2xl border border-dashed border-gray-200 px-5 py-3 text-left text-sm font-medium text-gray-700 transition-colors hover:border-gray-300 hover:bg-white dark:border-border dark:text-foreground dark:hover:bg-card"
      >
        <span>
          {showMore ? "Hide extra details" : "More details"}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {showMore ? "" : "Company, qualification, follow-up, owner and status (optional)"}
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 text-gray-400 transition-transform", showMore && "rotate-180")} />
      </button>

      {showMore ? (
      <>

      <LeadFormSectionWrapper id={1}>
        <LeadCompanyForm
          formData={formData}
          updateFormData={updateFormData}
          errors={errors}
        />
      </LeadFormSectionWrapper>

      <LeadFormSectionWrapper id={2}>
        <LeadQualificationForm
          formData={formData}
          updateFormData={updateFormData}
        />
      </LeadFormSectionWrapper>

      <LeadFormSectionWrapper id={3}>
        <LeadAdditionalForm
          formData={formData}
          updateFormData={updateFormData}
        />
        {customFieldDefinitions?.length > 0 && (
          <CustomFieldsSection
            fields={customFieldDefinitions}
            customData={formData.custom_fields_data}
            updateCustomData={updateCustomFieldData}
            errors={errors}
            compact
          />
        )}
      </LeadFormSectionWrapper>
      </>
      ) : null}
    </LeadFormShell>
      <UnsavedChangesDialog
        open={guard.dialog.open}
        onOpenChange={guard.dialog.onOpenChange}
        onStay={guard.dialog.onStay}
        onDiscard={guard.dialog.onDiscard}
        onSave={guard.dialog.onSave}
        saving={guard.dialog.saving}
      />
    </>
  );
}

CreateLead.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
