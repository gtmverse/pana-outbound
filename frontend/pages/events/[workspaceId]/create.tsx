// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import apiClient from "@/lib/apiClient";
import { getPrefillData, getDirectoryPrefillData } from "@/lib/eventsService";
import {
  DEFAULT_EVENT_PARTICIPATION,
  applyEventPrefillToFormData,
  isOwnedParticipation,
} from "@/lib/eventCreateFlow";
import useSWR from "swr";
import assetsService from "@/lib/assetsService";
import { resolveUploadMimeType } from "@/lib/uploadMimeType";
import { toast } from "react-hot-toast";
import {
  validateMapLinkForSubmit,
  mapLinkErrorFromApiDetails,
} from "@/lib/mapLinkValidation";
import {
  normalizeEventDateTimes,
  validateEventDateTimes,
} from "@/lib/eventDateValidation";
import { captureProductEvent } from "@/lib/posthog-client";

// Individual components
import { BasicDetailsForm } from "@/components/events/basic-details-form";
import { DateLocationForm } from "@/components/events/date-location-form";
import { GoalsPeopleForm, TargetIcpForm } from "@/components/events/goals-people-form";
import { isIcpProfilesUiEnabled } from "@/lib/icpProfilesFeature";
import { TeamForm } from "@/components/events/team-form";
import { FollowUpEmailsForm } from "@/components/events/follow-up-emails-form";
import { EventLandingForm } from "@/components/events/event-landing-form";
import {
  EventFormSection,
  EventFormSectionWrapper,
  EventFormShell,
  scrollToFirstEventFormError,
} from "@/components/events/event-form-ui";
import { CustomFieldsSection } from "@/components/custom-fields/custom-fields-section";
import { EventAgendaFormSection } from "@/components/events/event-agenda-form-section";
import { CompanyParticipationForm } from "@/components/events/company-participation-form";
import { workspacePath } from "@/lib/workspacePath";
import { eventTagsPayload } from "@/lib/eventTags";
import { eventGoalsPayload } from "@/lib/eventGoals";
import { useEventObjectives } from "@/lib/useEventObjectives";
import { targetIcpPayload } from "@/lib/eventIcp";
import { DEFAULT_OWNED_IS_PUBLIC_LISTING } from "@/lib/eventPublicListing";
import {
  companyParticipationPayload,
  defaultCompanyParticipation,
} from "@/lib/companyParticipation";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import {
  useFormPagePersistence,
  useRegisterFormSaveHandler,
} from "@/hooks/useFormPagePersistence";
import { buildFormDraftKey, loadFormDraft } from "@/lib/formDraftStorage";

function buildEventPayload(formData, user, { clearDraftFlag = false, objectives = [] } = {}) {
  const customFields = { ...(formData.custom_fields_data || {}) };
  if (clearDraftFlag) {
    delete customFields.event_create_draft;
  }

  return {
    ...formData,
    cover_image: formData.cover_image?.startsWith("blob:")
      ? ""
      : formData.cover_image,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    owner: formData.owner || user?.id,
    organizer: Array.isArray(formData.organizer)
      ? formData.organizer
      : formData.organizer
        ? [formData.organizer]
        : [],
    start_date: formData.start_date || null,
    end_date: formData.end_date || null,
    start_time: formData.start_time || null,
    end_time: formData.end_time || null,
    allocated_budget:
      formData.allocated_budget != null && formData.allocated_budget !== ""
        ? parseFloat(String(formData.allocated_budget))
        : undefined,
    default_expense_currency: formData.default_expense_currency || null,
    expected_leads:
      formData.expected_leads != null && formData.expected_leads !== ""
        ? parseInt(String(formData.expected_leads), 10)
        : undefined,
    expected_demo_bookings:
      formData.expected_demo_bookings != null &&
      formData.expected_demo_bookings !== ""
        ? parseInt(String(formData.expected_demo_bookings), 10)
        : undefined,
    expected_revenue:
      formData.expected_revenue != null && formData.expected_revenue !== ""
        ? parseFloat(String(formData.expected_revenue))
        : undefined,
    custom_fields_data: customFields,
    team: formData.team || null,
    external_lead_template: formData.external_lead_template || null,
    internal_lead_template: formData.internal_lead_template || null,
    external_lead_email_enabled: formData.external_lead_email_enabled !== false,
    internal_lead_email_enabled: formData.internal_lead_email_enabled !== false,
    landing_page_template: formData.landing_page_template || null,
    landing_page: {
      enabled: formData.landing_page_enabled !== false,
    },
    tags: eventTagsPayload(formData.tags),
    company_participation: isOwnedParticipation(customFields)
      ? defaultCompanyParticipation()
      : companyParticipationPayload(formData.company_participation),
    target_icp: targetIcpPayload(formData.target_icp),
    ...(isIcpProfilesUiEnabled() ? { icp_profile: formData.icp_profile || null } : {}),
    event_goals: eventGoalsPayload(formData.event_goals, objectives),
    ...(isOwnedParticipation(customFields)
      ? {
          is_public_listing: formData.is_public_listing !== false,
        }
      : {}),
  };
}

function buildOwnedDraftPayload(formData, user) {
  return {
    name: formData.name?.trim() || "Untitled event",
    status: "active",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    owner: user?.id,
    organizer: user?.email ? [user.email] : [],
    event_type: formData.event_type || null,
    event_subtype: formData.event_subtype || null,
    allocated_budget: 0,
    expected_leads: 0,
    expected_demo_bookings: 0,
    expected_revenue: 0,
    custom_fields_data: {
      ...(formData.custom_fields_data || {}),
      event_create_draft: true,
    },
    landing_page: {
      enabled: false,
    },
  };
}

export default function CreateEvent() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const user = userData?.user;
  const workspace = userData?.active_workspace;
  const { objectives } = useEventObjectives(workspace?.id);

  const [loading, setLoading] = useState(false);
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const appliedCalendarQuery = useRef(false);
  const appliedCreateFlowQuery = useRef(false);
  const draftInitRef = useRef(false);
  const [draftEventId, setDraftEventId] = useState(null);
  const [draftPreparing, setDraftPreparing] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    category: "",
    event_type: "",
    event_subtype: "",
    tags: [],
    description: "",
    cover_image: "",
    start_date: "",
    start_time: "",
    end_date: "",
    end_time: "",
    venue_name: "",
    address: "",
    city: "",
    state: "",
    country: "",
    map_link: "",
    organizer: [],
    invited_users: [],
    allocated_budget: null,
    default_expense_currency: "",
    expected_leads: null,
    expected_demo_bookings: null,
    expected_revenue: null,
    status: "active",
    custom_fields_data: {
      event_participation: DEFAULT_EVENT_PARTICIPATION,
    },
    company_participation: defaultCompanyParticipation(),
    target_icp: "",
    icp_profile: null,
    event_goals: {},
    team: "",
    external_lead_template: null,
    internal_lead_template: null,
    external_lead_email_enabled: true,
    internal_lead_email_enabled: true,
    landing_page_template: null,
    landing_page_enabled: true,
    is_public_listing: DEFAULT_OWNED_IS_PUBLIC_LISTING,
  });
  const [baseline, setBaseline] = useState(null);
  const baselineInitRef = useRef(false);

  useEffect(() => {
    if (!router.isReady || appliedCalendarQuery.current) return;
    const q = router.query;
    const pick = (k: string) => {
      const v = q[k];
      if (v == null) return undefined;
      return Array.isArray(v) ? v[0] : v;
    };
    const start_date = pick("start_date");
    const end_date = pick("end_date");
    const start_time = pick("start_time");
    const end_time = pick("end_time");
    if (!start_date && !end_date && !start_time && !end_time) return;
    appliedCalendarQuery.current = true;
    const dates = normalizeEventDateTimes({
      start_date: start_date ? String(start_date) : "",
      end_date: end_date ? String(end_date) : "",
      start_time: start_time ? String(start_time) : "",
      end_time: end_time ? String(end_time) : "",
    });
    setFormData((prev) => ({
      ...prev,
      ...dates,
    }));
  }, [router.isReady, router.query]);

  useEffect(() => {
    if (!router.isReady || !workspace?.id || appliedCreateFlowQuery.current) return;

    const pick = (k: string) => {
      const v = router.query[k];
      if (v == null) return undefined;
      return Array.isArray(v) ? v[0] : v;
    };

    const event_type = pick("event_type");
    const event_subtype = pick("event_subtype");
    const participation = pick("participation");

    if (!event_type && !event_subtype && !participation) {
      return;
    }

    appliedCreateFlowQuery.current = true;

    setFormData((prev) => ({
      ...prev,
      ...(event_type ? { event_type } : {}),
      ...(event_subtype ? { event_subtype } : {}),
      custom_fields_data: {
        ...prev.custom_fields_data,
        event_participation: participation || DEFAULT_EVENT_PARTICIPATION,
      },
    }));
  }, [router.isReady, router.query, workspace?.id]);

  const isOwned = isOwnedParticipation(formData.custom_fields_data);
  const formReady = Boolean(router.isReady && workspace?.id && !draftPreparing);
  const backHref = workspacePath(workspace?.id, "/events");

  useEffect(() => {
    if (!formReady || baselineInitRef.current) return;

    if (!isOwned) {
      baselineInitRef.current = true;
      const key = buildFormDraftKey(workspace.id, "event", "new");
      const draft = loadFormDraft(key);
      if (draft?.data) {
        setFormData(draft.data);
        setBaseline(JSON.parse(JSON.stringify(draft.data)));
        toast.success("Restored unsaved draft");
        return;
      }

      window.requestAnimationFrame(() => {
        setFormData((current) => {
          setBaseline(JSON.parse(JSON.stringify(current)));
          return current;
        });
      });
      return;
    }

    if (draftPreparing) return;
    baselineInitRef.current = true;
    window.requestAnimationFrame(() => {
      setFormData((current) => {
        setBaseline(JSON.parse(JSON.stringify(current)));
        return current;
      });
    });
  }, [formReady, isOwned, draftPreparing, workspace?.id]);

  const { clearDraft, requestLeave, guard, navigateAfterSave } = useFormPagePersistence({
    workspaceId: workspace?.id,
    formType: "event",
    entityId: "new",
    formData,
    baseline,
    ready: formReady && baseline !== null,
    enableDraft: !isOwned,
  });

  useEffect(() => {
    if (!router.isReady || !workspace?.id || !user?.id || !isOwned) return;
    if (draftInitRef.current) return;

    const existingDraft = router.query.draft;
    if (typeof existingDraft === "string" && existingDraft) {
      draftInitRef.current = true;
      setDraftEventId(existingDraft);
      return;
    }

    draftInitRef.current = true;
    setDraftPreparing(true);

    let cancelled = false;
    (async () => {
      try {
        const res = await apiClient.post(
          `/v1/${workspace.id}/events/`,
          buildOwnedDraftPayload(formData, user),
        );
        if (cancelled) return;
        const id = res?.id;
        if (!id) {
          throw new Error("Draft event was not created");
        }
        setDraftEventId(id);
        router.replace(
          {
            pathname: router.pathname,
            query: { ...router.query, draft: id },
          },
          undefined,
          { shallow: true },
        );
      } catch (error) {
        console.error("Failed to prepare owned event draft:", error);
        draftInitRef.current = false;
        toast.error("Could not load agenda editor. Refresh and try again.");
      } finally {
        if (!cancelled) {
          setDraftPreparing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router.isReady, workspace?.id, user?.id, isOwned]);

  const updateFormData = (updates) => {
    setFormData((prev) => ({ ...prev, ...updates }));
    // Clear errors for any field that just got a value
    setFormErrors((prev) => {
      const cleared = { ...prev };
      Object.keys(updates).forEach((key) => {
        if (updates[key] !== "" && updates[key] != null) delete cleared[key];
      });
      return cleared;
    });
  };

  const { data: customFieldData } = useSWR(
    workspace?.id ? `custom-fields-event` : null,
    () =>
      apiClient.get(`/v1/${workspace.id}/custom-fields/`, {
        params: { category: "event" },
      }),
  );

  const customFieldDefinitions = Array.isArray(customFieldData)
    ? customFieldData
    : customFieldData?.results || [];

  useEffect(() => {
    if (!router.isReady || !workspace?.id || !user?.email) return;
    const did = router.query.discovered_id;
    if (!did || typeof did !== "string") return;

    let cancelled = false;
    (async () => {
      try {
        const res = await getPrefillData(workspace.id, did);
        const pf = res.prefill || {};
        if (cancelled) return;
        const participation = router.query.participation
          ? Array.isArray(router.query.participation)
            ? router.query.participation[0]
            : router.query.participation
          : DEFAULT_EVENT_PARTICIPATION;
        const merged = applyEventPrefillToFormData({}, pf, user.email, {
          discovered_event_id: did,
          event_participation: participation,
        });
        const dates = normalizeEventDateTimes({
          start_date: merged.start_date,
          end_date: merged.end_date,
        });
        setFormData((prev) => ({
          ...prev,
          ...merged,
          ...dates,
        }));
        toast.success("Prefilled from AI discovery");
      } catch (e) {
        console.error(e);
        toast.error("Could not load discovered event for prefill");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router.isReady, router.query.discovered_id, workspace?.id, user?.email]);

  useEffect(() => {
    if (!router.isReady || !workspace?.id || !user?.email) return;
    const eid = router.query.directory_entry_id;
    if (!eid || typeof eid !== "string") return;
    if (router.query.discovered_id) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await getDirectoryPrefillData(workspace.id, eid);
        const pf = res.prefill || {};
        if (cancelled) return;
        const participation = router.query.participation
          ? Array.isArray(router.query.participation)
            ? router.query.participation[0]
            : router.query.participation
          : DEFAULT_EVENT_PARTICIPATION;
        const merged = applyEventPrefillToFormData({}, pf, user.email, {
          directory_entry_id: eid,
          event_participation: participation,
        });
        const dates = normalizeEventDateTimes({
          start_date: merged.start_date,
          end_date: merged.end_date,
        });
        setFormData((prev) => ({
          ...prev,
          ...merged,
          ...dates,
        }));
        toast.success("Prefilled from event directory");
      } catch (e) {
        console.error(e);
        toast.error("Could not load directory entry for prefill");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    router.isReady,
    router.query.directory_entry_id,
    router.query.discovered_id,
    workspace?.id,
    user?.email,
  ]);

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
    // Category and event_type are now optional
    const requiredFields = [
      "name",
    ];

    const newErrors: Record<string, string> = {};
    requiredFields.forEach((field) => {
      if (!formData[field]) newErrors[field] = "This field is required";
    });

    if (
      !formData.organizer ||
      !Array.isArray(formData.organizer) ||
      formData.organizer.length === 0
    ) {
      newErrors["organizer"] = "Select at least one event organizer";
    }

    // 🟢 ADD CUSTOM FIELDS VALIDATION
    customFieldDefinitions.forEach((field) => {
      if (field.required) {
        const value = formData.custom_fields_data?.[field.name];
        let isValid = true;

        // Check based on field type
        if (field.type === "checkbox") {
          isValid = value === true;
        } else if (field.type === "multi_select") {
          isValid = value && Array.isArray(value) && value.length > 0;
        } else {
          isValid = value && value !== "" && value !== null && value !== undefined;
        }

        if (!isValid) {
          newErrors[`custom_${field.name}`] = `${field.label} is required`;
        }
      }
    });

    const dateCheck = validateEventDateTimes(formData);
    if (!dateCheck.ok) {
      Object.assign(newErrors, dateCheck.errors);
    }

    if (Object.keys(newErrors).length > 0) {
      setFormErrors(newErrors);
      if (newErrors["organizer"] && !newErrors["name"]) {
        toast.error("Select at least one event organizer");
      } else if (
        ["start_date", "start_time", "end_date", "end_time"].some(
          (key) => newErrors[key],
        )
      ) {
        toast.error(dateCheck.message || "Please fix the event date and time");
      } else if (Object.keys(newErrors).some((key) => key.startsWith("custom_"))) {
        toast.error("Please fill in all required custom fields");
      } else {
        toast.error("Please fill in all required fields");
      }
      scrollToFirstEventFormError(newErrors, {
        hasCustomFields: customFieldDefinitions?.length > 0,
      });
      return;
    }

    setFormErrors({});

    if (isOwned && !draftEventId) {
      toast.error(
        draftPreparing
          ? "Agenda is still loading. Please wait a moment."
          : "Agenda could not be loaded. Refresh the page and try again.",
      );
      return;
    }

    setLoading(true);
    try {
      const workspaceId = workspace?.id;
      if (!workspaceId) throw new Error("Workspace not found");

      const payload = buildEventPayload(formData, user, {
        clearDraftFlag: true,
        objectives,
      });

      // 1. Save event (draft PATCH for owned, POST otherwise)
      if (thumbnailFile) {
        payload.cover_image = "";
      }

      let eventId = draftEventId;
      if (draftEventId) {
        await apiClient.patch(
          `/v1/${workspaceId}/events/${draftEventId}/`,
          payload,
        );
      } else {
        const eventRes = await apiClient.post(
          `/v1/${workspaceId}/events/`,
          payload,
        );
        eventId = eventRes?.id;
      }

      // 2. Upload thumbnail using real event ID, then update event
      if (thumbnailFile && eventId) {
        toast.loading("Uploading thumbnail...", { id: "uploading" });
        try {
          const mimeType = resolveUploadMimeType(thumbnailFile);
          const presigned = await assetsService.getPresignedUrl(
            workspaceId,
            eventId,
            {
              fileName: thumbnailFile.name,
              fileType: mimeType,
              groupId: "thumbnails",
            },
          );

          await fetch(presigned.url, {
            method: "PUT",
            headers: { "Content-Type": mimeType },
            body: thumbnailFile,
          });

          const fileExt =
            thumbnailFile.name.split(".").pop()?.toLowerCase() || "unknown";
          await assetsService.createAttachment(workspaceId, {
            module: "event_thumbnail",
            module_id: eventId,
            file_name: thumbnailFile.name,
            file_size: thumbnailFile.size,
            mime_type: mimeType,
            type: "image",
            extension_type: fileExt,
            s3_key: presigned.s3Key || presigned.s3_key,
            preview_url: presigned.publicUrl,
          });

          await apiClient.patch(
            `/v1/${workspaceId}/events/${eventId}/`,
            { cover_image: presigned.publicUrl },
          );
          toast.success("Thumbnail uploaded successfully", { id: "uploading" });
        } catch (uploadError) {
          console.error("Thumbnail upload failed:", uploadError);
          toast.error("Thumbnail upload failed, event created without it.", {
            id: "uploading",
          });
        }
      }
      navigateAfterSave(
        workspacePath(workspace?.id, eventId ? `/${eventId}` : "/events"),
      );
      captureProductEvent("event_created", {
        workspace_id: workspaceId,
        event_id: eventId ? String(eventId) : undefined,
        source: draftEventId ? "draft_finalize" : "direct_create",
        participation:
          formData?.custom_fields_data?.event_participation ||
          formData?.company_participation ||
          undefined,
      });
      toast.success("Event created successfully!");
    } catch (error) {
      console.error("Failed to create event:", error);
      const fromApi = mapLinkErrorFromApiDetails(error.details);
      if (fromApi) {
        toast.error(fromApi);
      } else {
        toast.error(error.message || "Error creating event");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async () => {
    const navigateAway = async () => {
      if (draftEventId && workspace?.id) {
        try {
          await apiClient.delete(`/v1/${workspace.id}/events/${draftEventId}/`);
        } catch (error) {
          console.error("Failed to discard draft event:", error);
        }
      }
      clearDraft();
      router.push(backHref);
    };
    requestLeave(navigateAway);
  };

  useRegisterFormSaveHandler(guard.registerSaveHandler, handleSubmit);

  return (
    <>
    <EventFormShell
      title="New event"
      backHref={backHref}
      onBack={() => requestLeave(backHref)}
      onCancel={handleCancel}
      submitLabel="Create event"
      loading={loading}
      onSubmit={handleSubmit}
      hasCustomFields={customFieldDefinitions?.length > 0}
      isOwnedEvent={isOwned}
    >
      <EventFormSectionWrapper id={0}>
        <BasicDetailsForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspace?.id}
          onThumbnailSelect={(file) => setThumbnailFile(file)}
          errors={formErrors}
        />
      </EventFormSectionWrapper>

      {!isOwned && (
        <EventFormSectionWrapper id={8}>
          <CompanyParticipationForm
            value={formData.company_participation}
            onChange={(company_participation) =>
              updateFormData({ company_participation })
            }
            errors={formErrors}
          />
        </EventFormSectionWrapper>
      )}

      <EventFormSectionWrapper id={1}>
        <DateLocationForm
          formData={formData}
          updateFormData={updateFormData}
          errors={formErrors}
        />
      </EventFormSectionWrapper>

      <EventFormSectionWrapper id={9}>
        <TargetIcpForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspace?.id}
        />
      </EventFormSectionWrapper>

      <EventFormSectionWrapper id={2}>
        <GoalsPeopleForm
          formData={formData}
          updateFormData={updateFormData}
          errors={formErrors}
          workspaceId={workspace?.id}
        />
      </EventFormSectionWrapper>

      <EventFormSectionWrapper id={3}>
        <TeamForm
          formData={formData}
          updateFormData={updateFormData}
          errors={formErrors}
          workspaceId={workspace?.id}
        />
      </EventFormSectionWrapper>

      {customFieldDefinitions?.length > 0 && (
        <EventFormSectionWrapper id={4}>
          <EventFormSection title="Additional info">
            <CustomFieldsSection
              fields={customFieldDefinitions}
              customData={formData.custom_fields_data}
              updateCustomData={updateCustomFieldData}
            />
          </EventFormSection>
        </EventFormSectionWrapper>
      )}

      <EventFormSectionWrapper id={5}>
        <EventLandingForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspace?.id}
        />
      </EventFormSectionWrapper>

      {isOwned && (
        <EventFormSectionWrapper id={7}>
          <EventAgendaFormSection
            workspaceId={workspace?.id}
            eventId={draftEventId}
            preparing={draftPreparing}
          />
        </EventFormSectionWrapper>
      )}

      <EventFormSectionWrapper id={6}>
        <FollowUpEmailsForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspace?.id}
        />
      </EventFormSectionWrapper>
    </EventFormShell>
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

CreateEvent.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
