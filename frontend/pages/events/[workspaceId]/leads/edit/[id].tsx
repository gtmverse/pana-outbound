// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import { PageLoader } from "@/components/ui/loader";
import MainLayout from "@/components/main-layout";
import apiClient from "@/lib/apiClient";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import useSWR from "swr";

import { LeadBasicForm } from "@/components/leads/lead-basic-form";
import { LeadCompanyForm } from "@/components/leads/lead-company-form";
import { LeadQualificationForm } from "@/components/leads/lead-qualification-form";
import { LeadAdditionalForm } from "@/components/leads/lead-additional-form";
import { CustomFieldsSection } from "@/components/custom-fields/custom-fields-section";
import {
  LeadFormShell,
  LeadFormSectionWrapper,
  buildLeadFormSteps,
  LEAD_FORM_STEP_IDS,
} from "@/components/leads/lead-form-ui";
import { LeadFormPreEventSignals, useLeadPreEventSignals } from "@/components/leads/lead-pre-event-signals";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import { workspacePath } from "@/lib/workspacePath";
import { readSafeReturnTo, withReturnTo } from "@/lib/record-detail-ui";
import { resolveListReturnUrl } from "@/lib/listReturnUrl";
import { parseLeadScoreInput } from "@/lib/leadScore";
import {
  followUpFormValue,
  followUpPayload,
  normalizeInterestedIn,
} from "@/lib/leadFieldOptions";
import { toast } from "react-hot-toast";
import {
  useFormPagePersistence,
  useRegisterFormSaveHandler,
} from "@/hooks/useFormPagePersistence";

export default function EditLead() {
  const router = useRouter();
  const { id } = router.query;
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspace = userData?.active_workspace;

  const [loading, setLoading] = useState(false);
  const [fetchingLead, setFetchingLead] = useState(true);
  // Follow-up as loaded, to send it only when the user changes it.
  const loadedFollowUp = useRef("");
  const [formData, setFormData] = useState({
    first_name: "",
    last_name: "",
    display_name: "",
    email: "",
    phone: "",
    company: "",
    job_title: "",
    website: "",
    event: "",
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
    pana_lifecycle_stage: "contact",
    photo_url: "",
  });
  const [originalFormData, setOriginalFormData] = useState(formData);

  const { data: customFieldData } = useSWR(
    workspace?.id ? `custom-fields-lead-edit-${workspace?.id}` : null,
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

  useEffect(() => {
    if (id && workspace?.id) {
      fetchLeadData();
    }
  }, [id, workspace?.id]);

  const fetchLeadData = async () => {
    try {
      setFetchingLead(true);
      const response = await apiClient.get(`/v1/${workspace.id}/leads/${id}/`);
      const raw = normalizeLeadApiResponse(response) ?? response;
      const leadData = mergeLeadFieldAliases(
        (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>,
      );

      loadedFollowUp.current = followUpFormValue(
        leadData.next_follow_up_date as string | null,
        leadData.follow_up_has_time as boolean,
      );
      const initialData = {
        first_name: leadData.first_name || "",
        last_name: leadData.last_name || "",
        display_name: leadData.display_name || "",
        email: leadData.email || "",
        phone: leadData.phone || "",
        company: leadData.company || "",
        job_title: leadData.job_title || "",
        website: leadData.website || "",
        event:
          leadData.event_id ||
          (typeof leadData.event === "object"
            ? leadData.event?.id
            : leadData.event) ||
          "",
        linkedin_url: leadData.linkedin_url || "",
        twitter_url: leadData.twitter_url || "",
        instagram_url: leadData.instagram_url || "",
        facebook_url: leadData.facebook_url || "",
        company_size: leadData.company_size || "",
        industry: leadData.industry || "",
        annual_revenue: leadData.annual_revenue || "",
        employee_count: leadData.employee_count || "",
        event_interest_level: leadData.event_interest_level || "",
        decision_maker: leadData.decision_maker || false,
        decision_role:
          leadData.decision_role ||
          (leadData.decision_maker ? "decision_maker" : ""),
        department: leadData.department || "",
        tech_stack: leadData.tech_stack || "",
        interested_in: normalizeInterestedIn(leadData.interested_in),
        purchase_timeline: leadData.purchase_timeline || "",
        deal_budget_range: leadData.deal_budget_range || "",
        meeting_intent: leadData.meeting_intent || "",
        customer_type: leadData.customer_type || "",
        assigned_to_id:
          leadData.assigned_to?.id || leadData.assigned_to_id || "",
        lead_score:
          typeof leadData.lead_score === "number" ? leadData.lead_score : null,
        status: leadData.status || "qualified",
        source: leadData.source || "manual",
        consent_given: leadData.consent_given || false,
        notes: leadData.notes || "",
        tags: leadData.tags || [],
        next_follow_up_date: loadedFollowUp.current,
        next_action: leadData.next_action || "",
        detailed_next_action: leadData.detailed_next_action || "",
        follow_up_reminder: leadData.follow_up_reminder || "",
        preferred_contact_method: leadData.preferred_contact_method || "email",
        custom_fields_data:
          leadData.custom_fields_data &&
          typeof leadData.custom_fields_data === "object"
            ? { ...leadData.custom_fields_data }
            : {},
        pana_lifecycle_stage:
          leadData.contact?.pana_lifecycle_stage ||
          leadData.pana_lifecycle_stage ||
          "contact",
        photo_url: leadData.avatar_url || leadData.photo_url || "",
      };
      setFormData(initialData);
      setOriginalFormData(initialData);
    } catch (error) {
      console.error("Failed to fetch lead:", error);
      alert("Error loading lead data");
      if (workspace?.id) {
        router.push(resolveListReturnUrl(workspace.id, "/leads"));
      }
    } finally {
      setFetchingLead(false);
    }
  };

  const updateFormData = (updates) => {
    setFormData((prev) => ({ ...prev, ...updates }));
  };

  const workspaceId = workspace?.id;
  const leadId = typeof id === "string" ? id : "";
  const formReady = !fetchingLead && Boolean(workspaceId && leadId);

  const { isDirty, clearDraft, requestLeave, guard, navigateAfterSave } = useFormPagePersistence({
    workspaceId,
    formType: "lead",
    entityId: leadId,
    formData,
    baseline: formReady ? originalFormData : null,
    ready: formReady,
    enableDraft: true,
    onRestore: (data) => setFormData(data),
  });

  const handleSubmit = async () => {
    // First name + company identify the lead (duplicate check); email is optional.
    const requiredFields = ["first_name", "company"];
    const missingFields = requiredFields.filter(
      (field) => !String(formData[field] ?? "").trim(),
    );
    const newErrors: Record<string, string> = {};

    missingFields.forEach((field) => {
      newErrors[field] = "This field is required";
    });

    if (missingFields.length > 0) {
      alert(
        `Please fill in all mandatory fields: ${missingFields
          .map((f) => f.replace("_", " "))
          .join(", ")}`,
      );
      return;
    }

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

    if (Object.keys(newErrors).some((key) => key.startsWith("custom_")))
      return toast.error("Please fill in all required custom fields");

    setLoading(true);
    try {
      const workspaceId = workspace?.id;
      if (!workspaceId) throw new Error("Workspace not found");

      const payload = {
        first_name: formData.first_name,
        last_name: formData.last_name,
        display_name: formData.display_name,
        email: formData.email,
        phone: formData.phone,
        company: formData.company,
        job_title: formData.job_title,
        website: formData.website,
        event_id: formData.event,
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
        // Only when the follow-up changed: resending it would reset its
        // timezone to this editor's and move its reminders.
        ...(formData.next_follow_up_date !== loadedFollowUp.current
          ? followUpPayload(formData.next_follow_up_date)
          : {}),
        next_action: formData.next_action || "",
        detailed_next_action: formData.detailed_next_action || "",
        follow_up_reminder: formData.follow_up_reminder || "",
        preferred_contact_method: formData.preferred_contact_method,
        custom_fields_data: formData.custom_fields_data || {},
        pana_lifecycle_stage: formData.pana_lifecycle_stage || "contact",
        ...(typeof formData.photo_url === "string" &&
        formData.photo_url.trim()
          ? { photo_url: formData.photo_url.trim() }
          : {}),
      };

      await apiClient.patch(`/v1/${workspaceId}/leads/${id}/`, payload);
      navigateAfterSave(
        withReturnTo(
          workspacePath(workspaceId, `/leads/${id}`),
          readSafeReturnTo(router.query),
        ),
      );
    } catch (error) {
      console.error("Failed to update lead:", error);
      alert("Error updating lead: " + (error.message || "Unknown error"));
    } finally {
      setLoading(false);
    }
  };

  useRegisterFormSaveHandler(guard.registerSaveHandler, handleSubmit);

  const leadRouteId = typeof id === "string" ? id : "";
  const { data: preEventSignals, isLoading: preEventSignalsLoading } =
    useLeadPreEventSignals(workspace?.id, leadRouteId);
  const showPreEventSection =
    !preEventSignalsLoading && (preEventSignals?.length ?? 0) > 0;
  const formSteps = buildLeadFormSteps({
    includePreEventSignals: showPreEventSection,
  });

  if (fetchingLead) {
    return <PageLoader />;
  }

  const backHref = withReturnTo(
    workspacePath(workspace?.id, `/leads/${id}`),
    readSafeReturnTo(router.query),
  );

  return (
    <>
      <LeadFormShell
        title="Edit Lead"
        backHref={backHref}
        onBack={() => requestLeave(backHref)}
        onCancel={() => requestLeave(backHref)}
        submitLabel="Update Lead"
        loading={loading}
        submitDisabled={!isDirty}
        onSubmit={handleSubmit}
        ready={!fetchingLead}
        steps={formSteps}
      >
      <LeadFormSectionWrapper id={LEAD_FORM_STEP_IDS.contact}>
        <LeadBasicForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspace?.id}
          showLifecycle
        />
      </LeadFormSectionWrapper>

      {showPreEventSection ? (
        <LeadFormSectionWrapper id={LEAD_FORM_STEP_IDS.preEventSignals}>
          <LeadFormPreEventSignals
            workspaceId={workspace?.id}
            leadId={leadRouteId}
          />
        </LeadFormSectionWrapper>
      ) : null}

      <LeadFormSectionWrapper id={LEAD_FORM_STEP_IDS.company}>
        <LeadCompanyForm
          formData={formData}
          updateFormData={updateFormData}
        />
      </LeadFormSectionWrapper>

      <LeadFormSectionWrapper id={LEAD_FORM_STEP_IDS.qualification}>
        <LeadQualificationForm
          formData={formData}
          updateFormData={updateFormData}
        />
      </LeadFormSectionWrapper>

      <LeadFormSectionWrapper id={LEAD_FORM_STEP_IDS.followUp}>
        <LeadAdditionalForm
          formData={formData}
          updateFormData={updateFormData}
        />
        {customFieldDefinitions?.length > 0 && (
          <CustomFieldsSection
            fields={customFieldDefinitions}
            customData={formData.custom_fields_data}
            updateCustomData={updateCustomFieldData}
            compact
          />
        )}
      </LeadFormSectionWrapper>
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

EditLead.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
