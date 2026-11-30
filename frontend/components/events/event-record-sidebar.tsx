import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import type { IconType } from "react-icons";
import {
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineCurrencyDollar,
  HiOutlineDocumentText,
  HiOutlineEnvelope,
  HiOutlineGlobeAlt,
  HiOutlineLink,
  HiOutlineMapPin,
  HiOutlineQueueList,
  HiOutlineRectangleStack,
  HiOutlineSignal,
  HiOutlineTag,
  HiOutlineUser,
  HiOutlineUserGroup,
} from "react-icons/hi2";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { formatMoney } from "@/lib/formatMoney";
import AssigneeRecordSelect from "@/components/leads/assignee-record-select";
import EditableRecordValue from "@/components/leads/editable-record-value";
import TagsRecordSelect from "@/components/leads/tags-record-select";
import CurrencySelect from "@/components/expenses/CurrencySelect";
import EventOrganizersRecordEditor from "@/components/events/event-organizers-record-editor";
import EventRecordDateRange from "@/components/events/event-record-date-range";
import EventRecordMultiline from "@/components/events/event-record-multiline";
import EventRecordSelect from "@/components/events/event-record-select";
import EventStatusRecordSelect from "@/components/events/event-status-record-select";
import { Switch } from "@/components/ui/switch";
import {
  completeEvent,
  getEvent,
  reopenEvent,
  updateEvent,
} from "@/lib/eventsService";
import { isOwnedEvent } from "@/lib/eventCreateFlow";
import {
  isPublicListingToggleOn,
  publicListingStatusLabel,
} from "@/lib/eventPublicListing";
import { eventTagsPayload } from "@/lib/eventTags";
import EventOverviewAgenda from "@/components/events/event-overview-agenda";
import EventOverviewGoalsTargets from "@/components/events/event-overview-goals-targets";
import {
  RecordSidebarDetailsTitle,
  RecordSidebarShell,
} from "@/components/record-sidebar-shell";
import { cn } from "@/lib/utils";

const EDITABLE_CUSTOM_FIELD_TYPES = new Set([
  "short_text",
  "long_text",
  "number",
  "url",
  "email",
  "phone",
]);

const HIDDEN_EVENT_CUSTOM_FIELDS = new Set([
  "event_participation",
  "discovered_event_id",
  "directory_entry_id",
]);

function formatCustomFieldDisplay(
  field: { type: string },
  raw: unknown,
  currency: string,
): string {
  if (raw == null || raw === "") return "";
  if (field.type === "number") {
    const num = Number(raw);
    return Number.isFinite(num) ? formatMoney(num, currency) : String(raw);
  }
  if (Array.isArray(raw)) return raw.map(String).join(", ");
  if (typeof raw === "boolean") return raw ? "Yes" : "No";
  return String(raw);
}

function parseCustomFieldSave(
  field: { type: string },
  next: string,
): string | number | null {
  if (field.type === "number") {
    const trimmed = next.trim();
    if (!trimmed) return null;
    const num = Number(trimmed.replace(/[^\d.-]/g, ""));
    return Number.isFinite(num) ? num : trimmed;
  }
  return next;
}

function followupEmailLabel(
  enabled: boolean | null | undefined,
  templateName?: string | null,
) {
  const name = templateName?.trim() || "Workspace default";
  return enabled === false ? `Off · ${name}` : name;
}

function RecordDetailRow({
  icon: Icon,
  label,
  children,
  valueClassName,
}: {
  icon: IconType;
  label: string;
  children: ReactNode;
  valueClassName?: string;
}) {
  return (
    <div className="grid grid-cols-[1rem_6.75rem_minmax(0,1fr)] items-start gap-x-2 py-1">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden />
      <span className="truncate pt-0.5 text-sm text-gray-500 dark:text-gray-400" title={label}>
        {label}
      </span>
      <div className={cn("min-w-0 text-sm text-gray-900 dark:text-gray-100", valueClassName)}>
        {children}
      </div>
    </div>
  );
}

interface EventRecordSidebarProps {
  event: any;
  workspaceId: string;
  eventId: string;
  canEdit?: boolean;
  onEventUpdate?: (event: any) => void;
}

export default function EventRecordSidebar({
  event,
  workspaceId,
  eventId,
  canEdit = false,
  onEventUpdate,
}: EventRecordSidebarProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";
  const isOwned = isOwnedEvent(event);

  const { data: customFieldData } = useSWR(
    workspaceId ? `custom-fields-event-sidebar-${workspaceId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/custom-fields/`, {
        params: { category: "event" },
      }),
  );

  const eventCustomFields = (
    Array.isArray(customFieldData)
      ? customFieldData
      : customFieldData?.results || []
  )
    .filter(
      (f: { is_active?: boolean; name?: string }) =>
        f.is_active !== false && !HIDDEN_EVENT_CUSTOM_FIELDS.has(f.name || ""),
    )
    .sort(
      (a: { order?: number }, b: { order?: number }) =>
        (a.order ?? 0) - (b.order ?? 0),
    );

  const customFieldsData =
    event?.custom_fields_data && typeof event.custom_fields_data === "object"
      ? event.custom_fields_data
      : {};

  const ownerAssignedTo =
    event?.owner || event?.owner_name
      ? {
          id:
            typeof event.owner === "object" && event.owner !== null
              ? String(event.owner.id ?? event.owner)
              : event.owner
                ? String(event.owner)
                : undefined,
          name:
            event.owner_name ||
            (typeof event.owner === "object" && event.owner !== null
              ? event.owner.name
              : undefined),
          email:
            typeof event.owner === "object" && event.owner !== null
              ? event.owner.email
              : undefined,
        }
      : null;

  const { data: typesRaw, isLoading: typesLoading } = useSWR(
    workspaceId ? `event-record-types-${workspaceId}` : null,
    () => apiClient.fetch(`/v1/${workspaceId}/types/`),
  );

  const { data: teamsRaw, isLoading: teamsLoading } = useSWR(
    workspaceId ? `event-record-teams-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
  );

  const typesArray = useMemo(() => {
    if (!typesRaw) return [];
    return Array.isArray(typesRaw)
      ? typesRaw
      : typesRaw?.data || typesRaw?.results || [];
  }, [typesRaw]);

  const teamsArray = useMemo(() => {
    if (!teamsRaw) return [];
    return Array.isArray(teamsRaw)
      ? teamsRaw
      : teamsRaw?.data || teamsRaw?.results || [];
  }, [teamsRaw]);

  const typeOptions = useMemo(
    () =>
      typesArray.map((type: { type_id: string; name: string }) => ({
        value: type.type_id,
        label: type.name,
      })),
    [typesArray],
  );

  const teamOptions = useMemo(
    () =>
      teamsArray
        .filter((team: { team_id?: string }) => team?.team_id)
        .map((team: { team_id: string; name: string }) => ({
          value: team.team_id,
          label: team.name,
        })),
    [teamsArray],
  );

  const selectedType = typesArray.find(
    (type: { type_id: string }) => type.type_id === event?.event_type,
  );

  const subtypeOptions = useMemo(() => {
    const subtypes = selectedType?.subtypes_data || [];
    return subtypes.map((subtype: { subtype_id: string; name: string }) => ({
      value: subtype.subtype_id,
      label: subtype.name,
    }));
  }, [selectedType]);

  const eventTypeId = event?.event_type ? String(event.event_type) : null;
  const eventSubtypeId = event?.event_subtype
    ? String(event.event_subtype)
    : null;
  const teamId = event?.team ? String(event.team) : null;

  const patchEvent = async (payload: Record<string, unknown>) => {
    const response = await updateEvent(workspaceId, eventId, payload);
    const updated = response?.data ?? response;
    onEventUpdate?.(updated);
    return updated;
  };

  const handleStatusChange = async (next: "active" | "completed") => {
    if (next === "completed") {
      const response = await completeEvent(workspaceId, eventId);
      const updated = response?.event ?? response?.data?.event;
      if (updated) {
        onEventUpdate?.(updated);
        return;
      }
    } else {
      const response = await reopenEvent(workspaceId, eventId);
      const updated = response?.event ?? response?.data?.event;
      if (updated) {
        onEventUpdate?.(updated);
        return;
      }
    }
    const refreshed = await getEvent(workspaceId, eventId);
    onEventUpdate?.(refreshed?.data ?? refreshed);
  };

  const [showAllDetails, setShowAllDetails] = useState(false);

  return (
    <RecordSidebarShell>
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="px-4 py-3">
        <RecordSidebarDetailsTitle />
        <div>
          <RecordDetailRow icon={HiOutlineSignal} label="Status">
            <EventStatusRecordSelect
              status={event?.status}
              canEdit={canEdit}
              onChange={handleStatusChange}
            />
          </RecordDetailRow>
          <RecordDetailRow icon={HiOutlineRectangleStack} label="Event type">
            <EventRecordSelect
              value={eventTypeId}
              displayLabel={event?.event_type_name}
              options={typeOptions}
              canEdit={canEdit}
              isLoading={typesLoading}
              emptyLabel="Set type…"
              onSave={(next) =>
                patchEvent({
                  event_type: next,
                  event_subtype: null,
                })
              }
            />
          </RecordDetailRow>
          <RecordDetailRow icon={HiOutlineQueueList} label="Sub type">
            <EventRecordSelect
              value={eventSubtypeId}
              displayLabel={event?.event_subtype_name}
              options={subtypeOptions}
              canEdit={canEdit}
              isLoading={typesLoading}
              emptyLabel="Set sub type…"
              disabled={!eventTypeId}
              disabledHint="Select event type first"
              onSave={(next) => patchEvent({ event_subtype: next })}
            />
          </RecordDetailRow>
          <RecordDetailRow icon={HiOutlineCalendarDays} label="Dates">
            <EventRecordDateRange
              startDate={event?.start_date}
              endDate={event?.end_date}
              canEdit={canEdit}
              onSave={(payload) => patchEvent(payload)}
            />
          </RecordDetailRow>
          <RecordDetailRow icon={HiOutlineMapPin} label="Venue">
            <EditableRecordValue
              value={event?.venue_name || ""}
              canEdit={canEdit}
              isEmpty={!event?.venue_name}
              emptyLabel="Set venue…"
              onSave={(next) => patchEvent({ venue_name: next })}
            />
          </RecordDetailRow>
          <RecordDetailRow icon={HiOutlineMapPin} label="City">
            <EditableRecordValue
              value={event?.city || ""}
              canEdit={canEdit}
              isEmpty={!event?.city}
              emptyLabel="Set city…"
              onSave={(next) => patchEvent({ city: next })}
            />
          </RecordDetailRow>
          <RecordDetailRow icon={HiOutlineBuildingOffice2} label="Sub-team">
            <EventRecordSelect
              value={teamId}
              displayLabel={event?.team_name}
              options={teamOptions}
              canEdit={canEdit}
              isLoading={teamsLoading}
              emptyLabel="No sub-team"
              onSave={(next) => patchEvent({ team: next })}
            />
          </RecordDetailRow>
          <RecordDetailRow
            icon={HiOutlineTag}
            label="Tags"
            valueClassName="overflow-visible"
          >
            <TagsRecordSelect
              workspaceId={workspaceId}
              tags={event?.tags || []}
              canEdit={canEdit}
              onSave={async (nextTags) => {
                await patchEvent({ tags: eventTagsPayload(nextTags) });
              }}
            />
          </RecordDetailRow>

          {showAllDetails ? (
            <>
              <RecordDetailRow icon={HiOutlineDocumentText} label="Name">
                <EditableRecordValue
                  value={event?.name || ""}
                  canEdit={canEdit}
                  isEmpty={!event?.name}
                  emptyLabel="Set name…"
                  onSave={(next) => patchEvent({ name: next })}
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineDocumentText} label="Description">
                <EventRecordMultiline
                  value={event?.description || ""}
                  canEdit={canEdit}
                  isEmpty={!event?.description}
                  emptyLabel="Set description…"
                  onSave={(next) => patchEvent({ description: next })}
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineMapPin} label="Address">
                <EditableRecordValue
                  value={event?.address || ""}
                  canEdit={canEdit}
                  isEmpty={!event?.address}
                  emptyLabel="Set address…"
                  onSave={(next) => patchEvent({ address: next })}
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineMapPin} label="State">
                <EditableRecordValue
                  value={event?.state || ""}
                  canEdit={canEdit}
                  isEmpty={!event?.state}
                  emptyLabel="Set state…"
                  onSave={(next) => patchEvent({ state: next })}
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineMapPin} label="Country">
                <EditableRecordValue
                  value={event?.country || ""}
                  canEdit={canEdit}
                  isEmpty={!event?.country}
                  emptyLabel="Set country…"
                  onSave={(next) => patchEvent({ country: next })}
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineUserGroup} label="Target ICP">
                <EditableRecordValue
                  value={event?.target_icp || ""}
                  canEdit={canEdit}
                  isEmpty={!event?.target_icp}
                  emptyLabel="Set target ICP…"
                  onSave={(next) => patchEvent({ target_icp: next })}
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineUserGroup} label="Exp. leads">
                <EditableRecordValue
                  value={String(event?.expected_leads ?? "")}
                  canEdit={canEdit}
                  isEmpty={event?.expected_leads == null}
                  emptyLabel="0"
                  onSave={(next) =>
                    patchEvent({ expected_leads: Number(next) || 0 })
                  }
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineCalendarDays} label="Exp. demos">
                <EditableRecordValue
                  value={String(event?.expected_demo_bookings ?? "")}
                  canEdit={canEdit}
                  isEmpty={event?.expected_demo_bookings == null}
                  emptyLabel="0"
                  onSave={(next) =>
                    patchEvent({ expected_demo_bookings: Number(next) || 0 })
                  }
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Exp. revenue">
                <EditableRecordValue
                  value={
                    event?.expected_revenue != null
                      ? `${workspaceCurrency} ${Number(event.expected_revenue).toLocaleString()}`
                      : ""
                  }
                  canEdit={canEdit}
                  isEmpty={event?.expected_revenue == null}
                  emptyLabel="Set revenue…"
                  onSave={(next) => {
                    const num = Number(next.replace(/[^\d.]/g, ""));
                    return patchEvent({
                      expected_revenue: Number.isFinite(num) ? num : 0,
                    });
                  }}
                />
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Budget">
                <EditableRecordValue
                  value={
                    event?.effective_allocated_budget != null ||
                    event?.allocated_budget != null
                      ? formatMoney(
                          event?.effective_allocated_budget ??
                            event?.allocated_budget ??
                            0,
                          event?.budget_base_currency || workspaceCurrency,
                        )
                      : ""
                  }
                  canEdit={canEdit}
                  isEmpty={event?.allocated_budget == null}
                  emptyLabel="Set budget…"
                  onSave={(next) => {
                    const num = Number(next.replace(/[^\d.]/g, ""));
                    return patchEvent({
                      allocated_budget: Number.isFinite(num) ? num : 0,
                    });
                  }}
                />
              </RecordDetailRow>
              {event?.landing_page_url ? (
                <RecordDetailRow icon={HiOutlineGlobeAlt} label="Landing page">
                  <a
                    href={event.landing_page_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-w-0 items-center gap-1 truncate text-[#8061FF] hover:underline"
                  >
                    <HiOutlineLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="truncate">Public page</span>
                  </a>
                </RecordDetailRow>
              ) : null}
              {event?.map_link ? (
                <RecordDetailRow icon={HiOutlineLink} label="Map">
                  <a
                    href={event.map_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate text-[#8061FF] hover:underline"
                  >
                    Open map
                  </a>
                </RecordDetailRow>
              ) : null}
              <RecordDetailRow
                icon={HiOutlineUser}
                label="Owner"
                valueClassName="overflow-visible"
              >
                <AssigneeRecordSelect
                  workspaceId={workspaceId}
                  assignedTo={ownerAssignedTo}
                  canEdit={false}
                  onSave={async () => {}}
                />
              </RecordDetailRow>
              {isOwned ? (
                <RecordDetailRow icon={HiOutlineGlobeAlt} label="Public event">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={isPublicListingToggleOn(
                          event?.public_listing_status,
                        )}
                        onCheckedChange={(checked) =>
                          void patchEvent({ is_public_listing: checked })
                        }
                        disabled={!canEdit}
                        aria-label="Public event"
                      />
                      <span className="text-sm text-gray-900">
                        {isPublicListingToggleOn(event?.public_listing_status)
                          ? "On"
                          : "Off"}
                      </span>
                    </div>
                    {publicListingStatusLabel(event?.public_listing_status) ? (
                      <span className="text-xs text-gray-500">
                        {publicListingStatusLabel(event?.public_listing_status)}
                      </span>
                    ) : null}
                  </div>
                </RecordDetailRow>
              ) : null}
              <RecordDetailRow
                icon={HiOutlineCurrencyDollar}
                label="Expense currency"
              >
                {canEdit ? (
                  <CurrencySelect
                    workspaceId={workspaceId}
                    value={
                      event?.default_expense_currency || workspaceCurrency
                    }
                    onChange={(code) =>
                      void patchEvent({ default_expense_currency: code })
                    }
                    className="h-8 w-full min-w-0 text-xs"
                  />
                ) : (
                  <span>
                    {event?.default_expense_currency || workspaceCurrency}
                  </span>
                )}
              </RecordDetailRow>
              {eventCustomFields.map(
                (field: {
                  id: string;
                  name: string;
                  label: string;
                  type: string;
                }) => {
                  const raw = customFieldsData[field.name];
                  const displayText = formatCustomFieldDisplay(
                    field,
                    raw,
                    workspaceCurrency,
                  );
                  const fieldEditable =
                    canEdit && EDITABLE_CUSTOM_FIELD_TYPES.has(field.type);
                  const FieldIcon =
                    field.type === "number"
                      ? HiOutlineCurrencyDollar
                      : HiOutlineDocumentText;

                  return (
                    <RecordDetailRow
                      key={field.id || field.name}
                      icon={FieldIcon}
                      label={field.label}
                    >
                      <EditableRecordValue
                        value={displayText}
                        copyValue={displayText}
                        canEdit={fieldEditable}
                        isEmpty={!displayText}
                        onSave={
                          fieldEditable
                            ? async (next) => {
                                await patchEvent({
                                  custom_fields_data: {
                                    ...customFieldsData,
                                    [field.name]: parseCustomFieldSave(
                                      field,
                                      next,
                                    ),
                                  },
                                });
                              }
                            : undefined
                        }
                      />
                    </RecordDetailRow>
                  );
                },
              )}
              <RecordDetailRow icon={HiOutlineEnvelope} label="Lead email">
                <span className="block truncate" title={followupEmailLabel(
                  event?.external_lead_email_enabled,
                  event?.external_lead_template_name,
                )}>
                  {followupEmailLabel(
                    event?.external_lead_email_enabled,
                    event?.external_lead_template_name,
                  )}
                </span>
              </RecordDetailRow>
              <RecordDetailRow icon={HiOutlineEnvelope} label="Team email">
                <span className="block truncate" title={followupEmailLabel(
                  event?.internal_lead_email_enabled,
                  event?.internal_lead_template_name,
                )}>
                  {followupEmailLabel(
                    event?.internal_lead_email_enabled,
                    event?.internal_lead_template_name,
                  )}
                </span>
              </RecordDetailRow>
            </>
          ) : null}

          <button
            type="button"
            onClick={() => setShowAllDetails((open) => !open)}
            className="mt-2 text-xs font-medium text-[#8061FF] hover:underline"
          >
            {showAllDetails ? "Show less" : "View all values"}
          </button>
        </div>
      </div>

      <div className="border-t border-[rgb(242,239,237)] px-4 py-3">
        <p className="mb-3 text-sm font-medium text-gray-900">Team members</p>
        <EventOrganizersRecordEditor
          organizers={event?.organizer}
          workspaceId={workspaceId}
          teamId={teamId}
          canEdit={canEdit}
          onSave={(emails) => patchEvent({ organizer: emails })}
        />
      </div>

      <div className="border-t border-[rgb(242,239,237)] px-4 py-3">
        <p className="mb-3 text-sm font-medium text-gray-900">Goals & targets</p>
        <EventOverviewGoalsTargets event={event} workspaceId={workspaceId} />
      </div>

      <EventOverviewAgenda
        event={event}
        workspaceId={workspaceId}
        canEdit={canEdit}
        variant="sidebar"
      />
      </div>
    </RecordSidebarShell>
  );
}
