//event-management/frontend/components/events/basic-details-form.tsx
import { useEffect, useMemo, useState } from "react";
import { HiOutlineChevronDown, HiOutlinePencil, HiOutlineXMark } from "react-icons/hi2";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import apiClient from "@/lib/apiClient";
import useSWR, { mutate } from "swr";
import { ThumbnailUpload } from "./thumbnail-upload";
import TypeForm from "@/components/settings/type-form";
import SubTypeForm from "@/components/settings/subtype-form";
import TagForm from "@/components/settings/tag-form";
import {
  EventFormSection,
  EventFormLabel,
  EVENT_FORM_LABEL_CLASS,
  eventFormInputClass,
  eventFormSelectButtonClass,
} from "@/components/events/event-form-ui";
import { cn } from "@/lib/utils";
import { normalizeEventTags, type EventTag } from "@/lib/eventTags";
import { toast } from "react-hot-toast";
import {
  DEFAULT_EVENT_PARTICIPATION,
  defaultSubtypeIdForType,
  eventTypesApiUrl,
  filterTypesForParticipation,
  getTypeDisplayName,
  isTypeComingSoon,
  prefillTypeSubtypeHints,
  resolveEventTypeSubtype,
  subtypesForType,
  typesListFromResponse,
  withSelectedTypeIncluded,
  type EventParticipation,
} from "@/lib/eventCreateFlow";
import {
  EventDirectoryNameInput,
  type DirectorySuggestion,
} from "@/components/events/event-directory-name-input";
import { getDirectoryPrefillData } from "@/lib/eventsService";
import { normalizeEventDateTimes } from "@/lib/eventDateValidation";
import { Switch } from "@/components/ui/switch";
import {
  publicListingStatusLabel,
  PUBLIC_LISTING_FIELD_HINT,
} from "@/lib/eventPublicListing";

interface BasicDetailsFormProps {
  formData: any;
  updateFormData: (data: any) => void;
  workspaceId?: string;
  eventId?: string;
  onThumbnailSelect?: (file: File) => void;
  errors?: Record<string, string>;
}

export function BasicDetailsForm({
  formData,
  updateFormData,
  workspaceId,
  eventId,
  onThumbnailSelect,
  errors = {},
}: BasicDetailsFormProps) {
  const [typeSheetOpen, setTypeSheetOpen] = useState(false);
  const [subTypeSheetOpen, setSubTypeSheetOpen] = useState(false);
  const [tagSheetOpen, setTagSheetOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<EventTag | null>(null);

  const selectedTags = useMemo(
    () => normalizeEventTags(formData.tags),
    [formData.tags],
  );

  // Get workspace_id from user data
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const inferredWorkspaceId = userData?.active_workspace?.id;
  const activeWorkspaceId = workspaceId || inferredWorkspaceId;

  const {
    data: types,
    error: typesError,
    isLoading: typesLoading,
  } = useSWR(
    activeWorkspaceId ? eventTypesApiUrl(activeWorkspaceId) : null,
    (url) => apiClient.fetch(url),
  );

  const typesArray = typesListFromResponse(types);

  const eventParticipation = (formData.custom_fields_data?.event_participation ||
    DEFAULT_EVENT_PARTICIPATION) as EventParticipation;

  const handleDirectorySelect = async (entry: DirectorySuggestion) => {
    if (!workspaceId) return;
    try {
      const res = await getDirectoryPrefillData(workspaceId, entry.id);
      const pf = res.prefill || {};
      const sd = pf.start_date != null ? String(pf.start_date).slice(0, 10) : "";
      const ed = pf.end_date != null ? String(pf.end_date).slice(0, 10) : "";
      const dates = normalizeEventDateTimes({ start_date: sd, end_date: ed });
      const typeHints = prefillTypeSubtypeHints(pf.custom_fields_data);
      const resolved = resolveEventTypeSubtype(typesArray, {
        eventName: String(pf.name ?? entry.name ?? ""),
        participation: eventParticipation,
        ...typeHints,
      });
      updateFormData({
        ...dates,
        name: pf.name ?? entry.name,
        description: pf.description ?? "",
        venue_name: pf.venue_name ?? "",
        city: pf.city ?? "",
        state: pf.state ?? "",
        country: pf.country ?? "",
        map_link: pf.map_link ?? "",
        cover_image: pf.cover_image ?? "",
        ...(eventParticipation === "owned"
          ? {
              allocated_budget: pf.allocated_budget ?? null,
              expected_leads: pf.expected_leads ?? null,
              expected_demo_bookings: pf.expected_demo_bookings ?? null,
              expected_revenue: pf.expected_revenue ?? null,
            }
          : {}),
        ...(resolved.event_type ? { event_type: resolved.event_type } : {}),
        ...(resolved.event_subtype ? { event_subtype: resolved.event_subtype } : {}),
        custom_fields_data: {
          ...(formData.custom_fields_data || {}),
          ...(pf.custom_fields_data || {}),
          directory_entry_id: entry.id,
        },
      });
      toast.success("Prefilled from event directory");
    } catch {
      toast.error("Could not load directory entry");
    }
  };

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >,
  ) => {
    if (e.target.name === "event_type") {
      const nextTypeId = e.target.value;
      const nextType = typesArray.find((type) => type.type_id === nextTypeId);
      const nextSubtype =
        eventParticipation === "sponsored"
          ? defaultSubtypeIdForType(nextType, formData.name)
          : "";
      updateFormData({
        event_type: nextTypeId,
        event_subtype: nextSubtype,
      });
    } else {
      updateFormData({
        [e.target.name]: e.target.value,
      });
    }
  };

  const visibleTypes = useMemo(
    () =>
      withSelectedTypeIncluded(
        typesArray,
        filterTypesForParticipation(
          typesArray,
          eventParticipation,
          formData.event_type,
        ),
        formData.event_type,
      ),
    [typesArray, eventParticipation, formData.event_type],
  );

  useEffect(() => {
    if (typesLoading || typesError || !typesArray.length) return;

    const typeHints = prefillTypeSubtypeHints(formData.custom_fields_data);
    const hasPrefillHints = Boolean(
      typeHints.aiEventType ||
        typeHints.format ||
        formData.custom_fields_data?.discovered_event_id ||
        formData.custom_fields_data?.directory_entry_id,
    );

    if (eventParticipation !== "sponsored" && !hasPrefillHints) return;

    const updates: Record<string, string> = {};
    const resolved = resolveEventTypeSubtype(typesArray, {
      eventName: formData.name,
      participation: eventParticipation,
      ...typeHints,
    });

    if (!formData.event_type && resolved.event_type) {
      updates.event_type = resolved.event_type;
    }

    const typeId = formData.event_type || resolved.event_type;
    const resolvedType = typesArray.find((row) => row.type_id === typeId);
    if (!formData.event_subtype && resolvedType) {
      const subtypeId =
        resolved.event_subtype ||
        defaultSubtypeIdForType(
          resolvedType,
          formData.name,
          typeHints.aiEventType,
        );
      if (subtypeId) {
        updates.event_subtype = subtypeId;
      }
    }

    if (Object.keys(updates).length > 0) {
      updateFormData(updates);
    }
  }, [
    typesLoading,
    typesError,
    typesArray,
    eventParticipation,
    formData.event_type,
    formData.event_subtype,
    formData.name,
    formData.custom_fields_data,
    updateFormData,
  ]);

  const selectedType = typesArray.find(
    (type) => type.type_id === formData.event_type,
  );

  const filteredSubtypes = useMemo(
    () => subtypesForType(selectedType, formData.event_subtype),
    [selectedType, formData.event_subtype],
  );

  const prefillLinks = useMemo(() => {
    const customFields = formData.custom_fields_data || {};
    const links: Array<{ label: string; url: string }> = [];
    const eventUrl = customFields.event_url;
    const registrationUrl =
      customFields.registration_url || customFields.ticket_url;
    if (typeof eventUrl === "string" && eventUrl.trim()) {
      links.push({ label: "Event website", url: eventUrl.trim() });
    }
    if (typeof registrationUrl === "string" && registrationUrl.trim()) {
      links.push({ label: "Registration", url: registrationUrl.trim() });
    }
    return links;
  }, [formData.custom_fields_data]);

  const { data: tagsData, mutate: mutateTags } = useSWR(
    activeWorkspaceId ? `/v1/${activeWorkspaceId}/tags/` : null,
    (url) => apiClient.fetch(url),
  );

  const availableTags = useMemo(() => {
    const list = Array.isArray(tagsData)
      ? tagsData
      : tagsData?.results || [];
    return list as EventTag[];
  }, [tagsData]);

  const unselectedTags = useMemo(
    () =>
      availableTags.filter(
        (tag) =>
          !selectedTags.some((t) => String(t.tag_id) === String(tag.tag_id)),
      ),
    [availableTags, selectedTags],
  );

  const handleSelectTag = (tagId: string) => {
    const tag = availableTags.find((t) => String(t.tag_id) === String(tagId));
    if (!tag) return;
    if (selectedTags.some((t) => String(t.tag_id) === String(tagId))) return;
    updateFormData({ tags: [...selectedTags, tag] });
  };

  const handleRemoveTag = (tagId: string) => {
    updateFormData({
      tags: selectedTags.filter((t) => String(t.tag_id) !== String(tagId)),
    });
  };

  const handleOpenCreateTag = () => {
    setEditingTag(null);
    setTagSheetOpen(true);
  };

  const handleOpenEditTag = (tag: EventTag) => {
    setEditingTag(tag);
    setTagSheetOpen(true);
  };

  const handleTagSheetOpenChange = (open: boolean) => {
    setTagSheetOpen(open);
    if (!open) setEditingTag(null);
  };

  const handleTagSaved = () => {
    if (!activeWorkspaceId) return;
    const refreshTags = mutate(`/v1/${activeWorkspaceId}/tags/`);
    mutateTags();
    void refreshTags.then((data) => {
      const list = (Array.isArray(data) ? data : data?.results || []) as EventTag[];
      if (editingTag) {
        const updated = list.find(
          (t) => String(t.tag_id) === String(editingTag.tag_id),
        );
        if (updated) {
          updateFormData({
            tags: selectedTags.map((t) =>
              String(t.tag_id) === String(updated.tag_id) ? updated : t,
            ),
          });
        }
      }
    });
    toast.success(editingTag ? "Tag updated" : "Tag created. Select it from the list.");
  };

  return (
    <EventFormSection title="Event information">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
            eventParticipation === "owned"
              ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200"
              : "bg-gray-100 text-gray-600 ring-1 ring-gray-200",
          )}
        >
          {eventParticipation === "owned" ? "Owned event" : "Sponsored event"}
        </span>
        {/* {eventParticipation === "owned" &&
        publicListingStatusLabel(formData.public_listing_status) ? (
          <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
            {publicListingStatusLabel(formData.public_listing_status)}
          </span>
        ) : null} */}
      </div>

      <div className="space-y-2">
        <Label htmlFor="name" className={EVENT_FORM_LABEL_CLASS}>
          Event name <span className="text-red-500">*</span>
        </Label>
        {workspaceId ? (
          <EventDirectoryNameInput
            workspaceId={workspaceId}
            value={formData.name || ""}
            onChange={(name) => updateFormData({ name })}
            onSelectEntry={handleDirectorySelect}
            required
            error={!!errors.name}
            className={eventFormInputClass(!!errors.name)}
          />
        ) : (
          <Input
            id="name"
            name="name"
            value={formData.name || ""}
            onChange={handleChange}
            placeholder="e.g. Annual Tech Summit"
            required
            className={cn(eventFormInputClass(!!errors.name), "h-9")}
          />
        )}
        {errors.name && (
          <p className="text-xs text-red-500">{errors.name}</p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="event_type" className={EVENT_FORM_LABEL_CLASS}>
              Event type
            </Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 px-2 text-xs text-gray-600 hover:bg-gray-50"
              onClick={() => setTypeSheetOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Add type
            </Button>
          </div>
          <select
            id="event_type"
            name="event_type"
            value={formData.event_type || ""}
            onChange={handleChange}
            className={eventFormInputClass()}
            disabled={typesLoading}
          >
            <option value="">Select type</option>
            {typesLoading && <option value="">Loading...</option>}
            {typesError && <option value="">Error loading types</option>}
            {!typesLoading && !typesError && visibleTypes.length === 0 && (
              <option value="">No types available</option>
            )}
            {visibleTypes.map((type) => (
              <option
                key={type.type_id}
                value={type.type_id}
                disabled={isTypeComingSoon(type)}
              >
                {getTypeDisplayName(type)}
                {isTypeComingSoon(type) ? " (Coming soon)" : ""}
              </option>
            ))}
          </select>
          <TypeForm
            open={typeSheetOpen}
            onOpenChange={setTypeSheetOpen}
            createMetadata={{ ownership: eventParticipation }}
            onSuccess={async (savedType) => {
              if (!activeWorkspaceId) return;
              const refreshed = await mutate(
                eventTypesApiUrl(activeWorkspaceId),
              );
              const types = typesListFromResponse(refreshed);
              const created =
                savedType?.type_id &&
                types.find((row) => row.type_id === savedType.type_id);
              if (created?.type_id) {
                updateFormData({
                  event_type: created.type_id,
                  event_subtype: "",
                });
                toast.success("Type created and selected");
              } else if (savedType?.type_id) {
                updateFormData({
                  event_type: savedType.type_id,
                  event_subtype: "",
                });
              }
            }}
            workspaceId={activeWorkspaceId}
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="event_subtype" className={EVENT_FORM_LABEL_CLASS}>
              Event sub type
            </Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 px-2 text-xs text-gray-600 hover:bg-gray-50"
              onClick={() => setSubTypeSheetOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Add sub type
            </Button>
          </div>
          <select
            id="event_subtype"
            name="event_subtype"
            value={formData.event_subtype || ""}
            onChange={handleChange}
            className={cn(
              eventFormInputClass(),
              "disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400",
            )}
            disabled={!formData.event_type}
          >
            <option value="">
              {!formData.event_type
                ? "Select event type first"
                : "Select subtype"}
            </option>
            {filteredSubtypes.map((subtype) => (
              <option key={subtype.subtype_id} value={subtype.subtype_id}>
                {subtype.name}
              </option>
            ))}
          </select>
          <SubTypeForm
            open={subTypeSheetOpen}
            onOpenChange={setSubTypeSheetOpen}
            linkToTypeId={formData.event_type || undefined}
            linkToTypeSubtypes={filteredSubtypes.map(
              (subtype) => subtype.subtype_id,
            )}
            onSuccess={async (savedSubType) => {
              if (!activeWorkspaceId) return;
              const refreshed = await mutate(
                eventTypesApiUrl(activeWorkspaceId),
              );
              const types = typesListFromResponse(refreshed);
              const parentType = types.find(
                (row) => row.type_id === formData.event_type,
              );
              const subtypeId = savedSubType?.subtype_id;
              const linked = parentType?.subtypes_data?.some(
                (row) => row.subtype_id === subtypeId,
              );
              if (subtypeId && linked) {
                updateFormData({ event_subtype: subtypeId });
                toast.success("Sub type created and selected");
              } else if (subtypeId) {
                updateFormData({ event_subtype: subtypeId });
              }
              mutate(`/v1/${activeWorkspaceId}/types/subtypes/`);
            }}
            workspaceId={activeWorkspaceId}
          />
        </div>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label className={EVENT_FORM_LABEL_CLASS}>Tags</Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-2 text-xs text-gray-600 hover:bg-gray-50"
            onClick={handleOpenCreateTag}
          >
            <Plus className="h-3.5 w-3.5" />
            Add tag
          </Button>
        </div>
        {selectedTags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selectedTags.map((tag) => (
              <div
                key={tag.tag_id}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                style={{
                  backgroundColor: `${tag.color}20`,
                  color: tag.color,
                  border: `1px solid ${tag.color}`,
                }}
              >
                {tag.title}
                <button
                  type="button"
                  onClick={() => handleRemoveTag(String(tag.tag_id))}
                  className="hover:opacity-70"
                  aria-label={`Remove ${tag.title}`}
                >
                  <HiOutlineXMark className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={eventFormSelectButtonClass()}>
              <span className="text-sm text-gray-500">Select existing tag…</span>
              <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-h-56 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto"
          >
            {unselectedTags.length > 0 ? (
              unselectedTags.map((tag) => (
                <div
                  key={tag.tag_id}
                  className="flex items-center gap-1 rounded-sm px-1 py-0.5 hover:bg-accent"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectTag(String(tag.tag_id))}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm px-1.5 py-1.5 text-left text-sm"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span className="truncate">{tag.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenEditTag(tag)}
                    className="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                    aria-label={`Edit ${tag.title}`}
                  >
                    <HiOutlinePencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            ) : (
              <div className="px-2 py-3 text-xs text-gray-500">
                {availableTags.length === 0
                  ? "No tags yet. Create one with Add tag."
                  : "All tags are already selected."}
              </div>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <p className="text-xs text-gray-400">
          Select from existing tags or create new ones
        </p>
        <TagForm
          open={tagSheetOpen}
          onOpenChange={handleTagSheetOpenChange}
          editingTag={editingTag}
          workspaceId={activeWorkspaceId}
          onSuccess={handleTagSaved}
          showButton={false}
        />
      </div>
      {prefillLinks.length > 0 ? (
        <div className="space-y-2">
          <p className={EVENT_FORM_LABEL_CLASS}>Event links</p>
          <ul className="space-y-1.5 rounded-lg border border-gray-100 bg-gray-50/60 px-3 py-2.5">
            {prefillLinks.map((link) => (
              <li key={`${link.label}-${link.url}`}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-violet-700 hover:underline"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="description" className={EVENT_FORM_LABEL_CLASS}>
          Event description
        </Label>
        <Textarea
          id="description"
          name="description"
          value={formData.description || ""}
          onChange={handleChange}
          placeholder="Describe your event..."
          className="min-h-[96px] text-sm"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="Event thumbnail" className={EVENT_FORM_LABEL_CLASS}>
          Event thumbnail
        </Label>
        <ThumbnailUpload
          value={formData.cover_image || ""}
          onChange={(url) => updateFormData({ cover_image: url })}
          workspaceId={activeWorkspaceId || ""}
          eventId={eventId || ""}
          onFileSelect={onThumbnailSelect}
        />
      </div>

      {eventParticipation === "owned" ? (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-gray-100 bg-gray-50/60 px-4 py-3">
          <EventFormLabel
            htmlFor="is_public_listing"
            hint={PUBLIC_LISTING_FIELD_HINT}
            className="mb-0"
          >
            Public event
          </EventFormLabel>
          <Switch
            id="is_public_listing"
            checked={formData.is_public_listing !== false}
            onCheckedChange={(checked) =>
              updateFormData({ is_public_listing: checked })
            }
            aria-label="Public event"
          />
        </div>
      ) : null}
    </EventFormSection>
  );
}
