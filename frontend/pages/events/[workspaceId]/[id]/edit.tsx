// @ts-nocheck
import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { PageLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import assetsService from "@/lib/assetsService";
import { resolveUploadMimeType } from "@/lib/uploadMimeType";
import { toast } from "react-hot-toast";
import {
  validateMapLinkForSubmit,
  mapLinkErrorFromApiDetails,
} from "@/lib/mapLinkValidation";
import { validateEventDateTimes } from "@/lib/eventDateValidation";
import { organizerEntriesToEmails } from "@/lib/organizerUtils";

// Individual components
import { BasicDetailsForm } from "@/components/events/basic-details-form";
import { DateLocationForm } from "@/components/events/date-location-form";
import { GoalsPeopleForm, TargetIcpForm } from "@/components/events/goals-people-form";
import { isIcpProfilesUiEnabled } from "@/lib/icpProfilesFeature";
import { TeamForm } from "@/components/events/team-form";
import { FollowUpEmailsForm } from "@/components/events/follow-up-emails-form";
import {
  EventFormSection,
  EventFormSectionWrapper,
  EventFormShell,
  scrollToFirstEventFormError,
} from "@/components/events/event-form-ui";
import { CustomFieldsSection } from "@/components/custom-fields/custom-fields-section";
import { EventAgendaFormSection } from "@/components/events/event-agenda-form-section";
import { CompanyParticipationForm } from "@/components/events/company-participation-form";
import { isOwnedParticipation } from "@/lib/eventCreateFlow";
import { workspacePath } from "@/lib/workspacePath";
import { isEventRecordId } from "@/lib/record-detail-ui";
import { eventTagsPayload, normalizeEventTags } from "@/lib/eventTags";
import {
  companyParticipationPayload,
  defaultCompanyParticipation,
  normalizeCompanyParticipation,
} from "@/lib/companyParticipation";
import { targetIcpPayload } from "@/lib/eventIcp";
import { isPublicListingToggleOn } from "@/lib/eventPublicListing";
import { eventGoalsPayload } from "@/lib/eventGoals";
import { useEventObjectives } from "@/lib/useEventObjectives";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import {
  useFormPagePersistence,
  useRegisterFormSaveHandler,
} from "@/hooks/useFormPagePersistence";

export default function EditEvent() {
  const router = useRouter();
  const { id } = router.query;
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspace = userData?.active_workspace;
  const workspaceId = workspace?.id;
  const { objectives } = useEventObjectives(workspaceId);

  const [loading, setLoading] = useState(false);
  const [fetchingEvent, setFetchingEvent] = useState(true);
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formData, setFormData] = useState({
    name: "",
    category: "",
    event_type: "",
    event_subtype: "",
    tags: [],
    description: "",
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
    cover_image: "",
    status: "active",
    custom_fields_data: {},
    company_participation: defaultCompanyParticipation(),
    target_icp: "",
    icp_profile: null,
    event_goals: {},
    team: "",
    external_lead_template: null,
    internal_lead_template: null,
    external_lead_email_enabled: true,
    internal_lead_email_enabled: true,
  });
  const [originalFormData, setOriginalFormData] = useState(null);

  useEffect(() => {
    if (isEventRecordId(id) && workspaceId) {
      fetchEvent();
    }
  }, [id, workspaceId]);

  const fetchEvent = async () => {
    if (!isEventRecordId(id) || !workspaceId) return;
    try {
      setFetchingEvent(true);
      const response = await apiClient.get(`/v1/${workspaceId}/events/${id}/`);
      const event = response.data || response;

      // Pre-fill form with existing event data
      const initialData = {
        name: event.name || "",
        category: event.category || "",
        event_type: event.event_type || "",
        event_subtype: event.event_subtype || "",
        tags: normalizeEventTags(event.tags),
        description: event.description || "",
        start_date: event.start_date ? event.start_date.split("T")[0] : "",
        // The time comes from start_time / end_time, which is where it is
        // stored. Reading it out of the *date* field instead gave every event
        // the same time: "2026-09-11" has no time in it, so new Date() reads it
        // as midnight UTC and toTimeString() renders that in the browser's zone
        // — 05:30 for anyone in IST, on both fields, whatever the event was
        // actually set to. Worse than a wrong label: the form saves what it
        // shows, so opening an event and pressing Save moved it to 05:30.
        start_time: event.start_time ? event.start_time.slice(0, 5) : "",
        end_date: event.end_date ? event.end_date.split("T")[0] : "",
        end_time: event.end_time ? event.end_time.slice(0, 5) : "",
        venue_name: event.venue_name || "",
        address: event.address || "",
        city: event.city || "",
        state: event.state || "",
        country: event.country || "",
        map_link: event.map_link || "",
        organizer: organizerEntriesToEmails(event.organizer),
        invited_users: organizerEntriesToEmails(event.invited_users),
        allocated_budget: event.allocated_budget ?? null,
        default_expense_currency: event.default_expense_currency || "",
        expected_leads: event.expected_leads ?? null,
        expected_demo_bookings: event.expected_demo_bookings ?? null,
        expected_revenue: event.expected_revenue ?? null,
        cover_image: event.cover_image || "",
        status: event.status || "active",
        custom_fields_data: event.custom_fields_data || {},
        target_icp: event.target_icp || "",
        icp_profile: event.icp_profile || null,
        event_goals: event.event_goals || {},
        company_participation: normalizeCompanyParticipation(
          event.company_participation,
        ),
        team: event.team || "",
        external_lead_template: event.external_lead_template || null,
        internal_lead_template: event.internal_lead_template || null,
        external_lead_email_enabled: event.external_lead_email_enabled !== false,
        internal_lead_email_enabled: event.internal_lead_email_enabled !== false,
        is_public_listing: isPublicListingToggleOn(event.public_listing_status),
        public_listing_status: event.public_listing_status || "private",
      };
      setFormData(initialData);
      setOriginalFormData(JSON.parse(JSON.stringify(initialData)));
    } catch (error) {
      console.error("Failed to fetch event:", error);
      alert("Failed to load event details");
    } finally {
      setFetchingEvent(false);
    }
  };

  const updateFormData = (updates) => {
    setFormData((prev) => ({ ...prev, ...updates }));
    setFormErrors((prev) => {
      const cleared = { ...prev };
      Object.keys(updates).forEach((key) => {
        if (updates[key] !== "" && updates[key] != null) delete cleared[key];
      });
      return cleared;
    });
  };

  const { data: customFieldData } = useSWR(
    workspaceId ? `custom-fields-event` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/custom-fields/`, {
        params: { category: "event" },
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

  /** Presigned API may expose camelCase or snake_case depending on client/proxy. */
  const presignedPublicUrl = (presigned) => {
    if (!presigned || typeof presigned !== "object") return "";
    const u = presigned.publicUrl ?? presigned.public_url ?? "";
    return typeof u === "string" ? u.trim() : "";
  };

  const handleSubmit = async () => {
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
      } else if (Object.keys(newErrors).some(key => key.startsWith("custom_"))) {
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

    try {
      setLoading(true);

      const mapCheck = validateMapLinkForSubmit(formData.map_link);
      if (!mapCheck.ok) {
        toast.error(mapCheck.message);
        return;
      }

      const coverRaw = formData.cover_image?.trim?.() ?? formData.cover_image;
      const coverSafe =
        typeof coverRaw === "string" &&
          (coverRaw.startsWith("blob:") ||
            coverRaw.startsWith("data:") ||
            coverRaw.startsWith("Blob:"))
          ? ""
          : coverRaw || "";

      const payload = {
        ...formData,
        cover_image: coverSafe,
        map_link: mapCheck.value,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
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
        custom_fields_data: formData.custom_fields_data,
        target_icp: targetIcpPayload(formData.target_icp),
        ...(isIcpProfilesUiEnabled() ? { icp_profile: formData.icp_profile || null } : {}),
        event_goals: eventGoalsPayload(formData.event_goals, objectives),
        company_participation: isOwnedParticipation(formData.custom_fields_data)
          ? defaultCompanyParticipation()
          : companyParticipationPayload(formData.company_participation),
        team: formData.team || null,
        external_lead_template: formData.external_lead_template || null,
        internal_lead_template: formData.internal_lead_template || null,
        external_lead_email_enabled: formData.external_lead_email_enabled !== false,
        internal_lead_email_enabled: formData.internal_lead_email_enabled !== false,
        tags: eventTagsPayload(formData.tags),
        ...(isOwnedParticipation(formData.custom_fields_data)
          ? { is_public_listing: formData.is_public_listing !== false }
          : {}),
      };

      // 1. Synchronous thumbnail upload if NEW file selected
      if (thumbnailFile) {
        toast.loading("Uploading thumbnail...", { id: "uploading" });
        try {
          const mimeType = resolveUploadMimeType(thumbnailFile);
          const presigned = await assetsService.getPresignedUrl(
            workspaceId,
            id,
            {
              fileName: thumbnailFile.name,
              fileType: mimeType,
              groupId: "thumbnails",
            },
          );

          const uploadUrl = presigned.url ?? presigned.upload_url;
          if (!uploadUrl) {
            throw new Error("No upload URL returned from server");
          }

          await fetch(uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": mimeType },
            body: thumbnailFile,
          });

          const fileExt =
            thumbnailFile.name.split(".").pop()?.toLowerCase() || "unknown";
          const pub = presignedPublicUrl(presigned);
          const attachment = await assetsService.createAttachment(workspaceId, {
            module: "event_thumbnail",
            module_id: id,
            file_name: thumbnailFile.name,
            file_size: thumbnailFile.size,
            mime_type: mimeType,
            type: "image",
            extension_type: fileExt,
            s3_key: presigned.s3Key || presigned.s3_key,
            preview_url: pub || undefined,
          });

          const finalCover =
            (attachment &&
              (attachment.url || attachment.preview_url || "").trim()) ||
            pub;
          if (finalCover && /^https?:\/\//i.test(finalCover)) {
            payload.cover_image = finalCover;
          }
          toast.success("Thumbnail uploaded successfully!", {
            id: "uploading",
          });
        } catch (uploadError) {
          console.error("Thumbnail upload failed:", uploadError);
          toast.error("Thumbnail upload failed, sticking with old image.", {
            id: "uploading",
          });
        }
      }

      // 2. Save event changes with the final S3 URL
      await apiClient.put(`/v1/${workspaceId}/events/${id}/`, payload);
      navigateAfterSave(workspacePath(workspaceId, `/${id}`));
      toast.success("Changes saved successfully!");
    } catch (error) {
      console.error("Failed to update event:", error);
      const fromApi = mapLinkErrorFromApiDetails(error.details);
      if (fromApi) {
        toast.error(fromApi);
      } else {
        toast.error(error.message || "Error updating event");
      }
    } finally {
      setLoading(false);
    }
  };

  const isOwned = isOwnedParticipation(formData.custom_fields_data);
  const formReady = !fetchingEvent && Boolean(workspaceId && id);
  const backHref = workspacePath(workspaceId, id ? `/${id}` : "/events");

  const { isDirty, clearDraft, requestLeave, guard, navigateAfterSave } = useFormPagePersistence({
    workspaceId,
    formType: "event",
    entityId: typeof id === "string" ? id : "new",
    formData,
    baseline: formReady ? originalFormData : null,
    ready: formReady,
    enableDraft: true,
    onRestore: (data) => setFormData(data),
  });

  useRegisterFormSaveHandler(guard.registerSaveHandler, handleSubmit);

  if (fetchingEvent) {
    return <PageLoader />;
  }

  return (
    <>
    <EventFormShell
      title={formData.name || "Edit event"}
      backHref={backHref}
      onBack={() => requestLeave(backHref)}
      onCancel={() => requestLeave(backHref)}
      submitLabel="Save changes"
      loading={loading}
      submitDisabled={!isDirty}
      onSubmit={handleSubmit}
      hasCustomFields={customFieldDefinitions?.length > 0}
      isEditMode
      isOwnedEvent={isOwned}
    >
      <EventFormSectionWrapper id={0}>
        <BasicDetailsForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspaceId}
          eventId={id}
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
          workspaceId={workspaceId}
        />
      </EventFormSectionWrapper>

      <EventFormSectionWrapper id={2}>
        <GoalsPeopleForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspaceId}
        />
      </EventFormSectionWrapper>

      <EventFormSectionWrapper id={3}>
        <TeamForm
          formData={formData}
          updateFormData={updateFormData}
          errors={formErrors}
          workspaceId={workspaceId}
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

      {isOwned && (
        <EventFormSectionWrapper id={7}>
          <EventAgendaFormSection
            workspaceId={workspaceId}
            eventId={typeof id === "string" ? id : undefined}
          />
        </EventFormSectionWrapper>
      )}

      <EventFormSectionWrapper id={6}>
        <FollowUpEmailsForm
          formData={formData}
          updateFormData={updateFormData}
          workspaceId={workspaceId}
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

EditEvent.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
