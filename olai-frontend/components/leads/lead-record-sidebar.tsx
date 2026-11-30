import { useMemo, useState, type ReactNode } from "react";
import type { IconType } from "react-icons";
import Link from "next/link";
import {
  HiOutlineAtSymbol,
  HiOutlineArrowPath,
  HiOutlineBriefcase,
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineCurrencyDollar,
  HiOutlineDocumentText,
  HiOutlineGlobeAlt,
  HiOutlineIdentification,
  HiOutlineLink,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineSignal,
  HiOutlineTag,
  HiOutlineUser,
  HiOutlineUserGroup,
} from "react-icons/hi2";
import { FaFacebook, FaInstagram, FaLinkedinIn, FaXTwitter } from "react-icons/fa6";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import AssigneeRecordSelect from "@/components/leads/assignee-record-select";
import EditableRecordValue from "@/components/leads/editable-record-value";
import LeadAdditionalContacts from "@/components/leads/LeadAdditionalContacts";
import StatusRecordSelect from "@/components/leads/status-record-select";
import LifecycleRecordSelect from "@/components/leads/lifecycle-record-select";
import TagsRecordSelect from "@/components/leads/tags-record-select";
import SourceRecordSelect from "@/components/leads/source-record-select";
import EventRecordSelect from "@/components/events/event-record-select";
import {
  RecordSidebarDetailsTitle,
  RecordSidebarShell,
} from "@/components/record-sidebar-shell";
import { leadSourceLabel } from "@/lib/leadSource";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import { workspacePath } from "@/lib/workspacePath";
import { formatMoney } from "@/lib/formatMoney";
import { cn } from "@/lib/utils";

function leadDisplayName(lead: any): string {
  if (lead.first_name || lead.last_name) {
    return `${lead.first_name || ""} ${lead.last_name || ""}`.trim();
  }
  return lead.display_name || lead.email || "Unknown lead";
}

function parseLocationInput(input: string) {
  const trimmed = input.trim();
  if (!trimmed) return { city: "", state: "", country: "" };
  const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 1) return { city: parts[0], state: "", country: "" };
  if (parts.length === 2) {
    return { city: parts[0], state: "", country: parts[1] };
  }
  return {
    city: parts[0],
    state: parts[1],
    country: parts.slice(2).join(", "),
  };
}

function formatLocation(lead: {
  city?: string;
  state?: string;
  country?: string;
}) {
  return [lead.city, lead.state, lead.country].filter(Boolean).join(", ");
}

function normalizeUrlInput(input: string) {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function normalizeTelHref(phone: string) {
  const trimmed = phone.trim();
  if (!trimmed) return "";
  return `tel:${trimmed.replace(/\s/g, "")}`;
}

function parseNameParts(fullName: string) {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return { first_name: "", last_name: "", display_name: "" };
  }
  const parts = trimmed.split(/\s+/);
  const first_name = parts[0] || "";
  const last_name = parts.slice(1).join(" ");
  return { first_name, last_name, display_name: trimmed };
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
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
      <span className="truncate pt-0.5 text-sm text-gray-500" title={label}>
        {label}
      </span>
      <div className={cn("min-w-0", valueClassName)}>{children}</div>
    </div>
  );
}

interface LeadRecordSidebarProps {
  lead: any;
  workspaceId: string;
  leadId: string;
  canEdit?: boolean;
  onLeadUpdate?: (lead: any) => void;
}

const EDITABLE_CUSTOM_FIELD_TYPES = new Set([
  "short_text",
  "long_text",
  "number",
  "url",
  "email",
  "phone",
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

export default function LeadRecordSidebar({
  lead,
  workspaceId,
  leadId,
  canEdit = false,
  onLeadUpdate,
}: LeadRecordSidebarProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const { data: customFieldData } = useSWR(
    workspaceId ? `custom-fields-lead-sidebar-${workspaceId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/custom-fields/`, {
        params: { category: "lead" },
      }),
  );

  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    workspaceId ? `lead-record-events-${workspaceId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/`, {
        params: { page_size: 500 },
      }),
  );

  const eventOptions = useMemo(() => {
    const rows = Array.isArray(eventsData)
      ? eventsData
      : eventsData?.results || [];
    return rows.map(
      (ev: { id: string; name?: string; start_date?: string }) => ({
        value: String(ev.id),
        label: ev.start_date
          ? `${ev.name || "Event"} (${ev.start_date.split("T")[0]})`
          : ev.name || "Event",
      }),
    );
  }, [eventsData]);

  const leadCustomFields = (
    Array.isArray(customFieldData)
      ? customFieldData
      : customFieldData?.results || []
  )
    .filter((f: { is_active?: boolean }) => f.is_active !== false)
    .sort(
      (a: { order?: number }, b: { order?: number }) =>
        (a.order ?? 0) - (b.order ?? 0),
    );

  const customFieldsData =
    lead?.custom_fields_data && typeof lead.custom_fields_data === "object"
      ? lead.custom_fields_data
      : {};

  const name = leadDisplayName(lead);
  const eventId =
    lead.event?.id || lead.event_id
      ? String(lead.event?.id || lead.event_id)
      : null;
  const eventDisplay = (lead.event?.name || lead.event_name || "").trim();
  const sourceLabel = leadSourceLabel(lead.source, lead.raw_payload, lead.event_channel);
  const locationText = formatLocation(lead);
  const ipLocationText = [lead.ip_city, lead.ip_state, lead.ip_country]
    .filter(Boolean)
    .join(", ");

  const patchLead = async (payload: Record<string, unknown>) => {
    const response = await apiClient.patch(
      `/v1/${workspaceId}/leads/${leadId}/`,
      payload,
    );
    const raw = normalizeLeadApiResponse(response) ?? response;
    const updated = mergeLeadFieldAliases(
      (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>,
    );
    onLeadUpdate?.(updated);
    return updated;
  };

  const [showAllDetails, setShowAllDetails] = useState(false);

  return (
    <RecordSidebarShell className="self-stretch lg:overflow-y-auto">
      <div className="px-4 py-3">
          <RecordSidebarDetailsTitle />

          <div>
            <RecordDetailRow icon={HiOutlineUser} label="Name">
              <EditableRecordValue
                value={name}
                canEdit={canEdit}
                isEmpty={!name}
                onSave={async (next) => {
                  await patchLead(parseNameParts(next));
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineIdentification} label="Display name">
              <EditableRecordValue
                value={lead.display_name || ""}
                canEdit={canEdit}
                isEmpty={!lead.display_name}
                emptyLabel="Set display name…"
                onSave={async (next) => {
                  await patchLead({ display_name: next });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineAtSymbol} label="Primary email">
              <EditableRecordValue
                value={lead.email || ""}
                canEdit={canEdit}
                isEmpty={!lead.email}
                asLink={!!lead.email}
                href={lead.email ? `mailto:${lead.email}` : undefined}
                onSave={async (next) => {
                  await patchLead({ email: next });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlinePhone} label="Primary phone">
              <EditableRecordValue
                value={lead.phone || ""}
                canEdit={canEdit}
                isEmpty={!lead.phone}
                emptyLabel="Set phone…"
                asLink={!!lead.phone}
                href={lead.phone ? normalizeTelHref(lead.phone) : undefined}
                onSave={async (next) => {
                  await patchLead({ phone: next.trim() });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow
              icon={HiOutlineAtSymbol}
              label="More contacts"
              valueClassName="overflow-visible"
            >
              <LeadAdditionalContacts
                lead={lead}
                canEdit={canEdit}
                patchLead={patchLead}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineBuildingOffice2} label="Company">
              <EditableRecordValue
                value={lead.company || ""}
                canEdit={canEdit}
                isEmpty={!lead.company}
                onSave={async (next) => {
                  await patchLead({ company: next });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineBriefcase} label="Job title">
              <EditableRecordValue
                value={lead.job_title || ""}
                canEdit={canEdit}
                isEmpty={!lead.job_title}
                onSave={async (next) => {
                  await patchLead({ job_title: next });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineLink} label="Website">
              <EditableRecordValue
                value={lead.website || ""}
                canEdit={canEdit}
                isEmpty={!lead.website}
                emptyLabel="Set website…"
                asLink={!!lead.website}
                href={
                  lead.website ? normalizeUrlInput(lead.website) : undefined
                }
                onSave={async (next) => {
                  await patchLead({
                    website: next.trim() ? normalizeUrlInput(next) : "",
                  });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineSignal} label="Status">
              <StatusRecordSelect
                workspaceId={workspaceId}
                status={lead.status}
                canEdit={canEdit}
                onSave={async (slug) => {
                  await patchLead({ status: slug });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineArrowPath} label="Lifecycle">
              <LifecycleRecordSelect
                leadOrStage={lead}
                canEdit={canEdit}
                onSave={async (stage) => {
                  await patchLead({ pana_lifecycle_stage: stage });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineGlobeAlt} label="Source">
              <SourceRecordSelect
                source={lead.source}
                rawPayload={lead.raw_payload}
                eventChannel={lead.event_channel}
                canEdit={canEdit}
                onSave={async (newSource) => {
                  await patchLead({ source: newSource });
                }}
              />
            </RecordDetailRow>

            {showAllDetails ? (
              <div className="contents">
            <RecordDetailRow
              icon={HiOutlineUserGroup}
              label="Assigned to"
              valueClassName="overflow-visible"
            >
              <AssigneeRecordSelect
                workspaceId={workspaceId}
                assignedTo={lead.assigned_to}
                canEdit={canEdit}
                onSave={async (userId) => {
                  await patchLead({ assigned_to_id: userId });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow
              icon={HiOutlineTag}
              label="Tags"
              valueClassName="overflow-visible"
            >
              <TagsRecordSelect
                workspaceId={workspaceId}
                tags={lead.tags || []}
                canEdit={canEdit}
                onSave={async (nextTags) => {
                  await patchLead({
                    tags: nextTags.map((tag) => ({
                      tag_id: tag.tag_id,
                      title: tag.title,
                      color: tag.color,
                    })),
                  });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineCalendarDays} label="Event">
              {canEdit ? (
                <EventRecordSelect
                  value={eventId}
                  displayLabel={eventDisplay}
                  options={eventOptions}
                  canEdit={canEdit}
                  isLoading={eventsLoading}
                  emptyLabel="No event"
                  onSave={async (next) => {
                    await patchLead({ event_id: next });
                  }}
                />
              ) : eventId && eventDisplay ? (
                <Link
                  href={workspacePath(workspaceId, `/${eventId}`)}
                  className="block min-w-0 truncate text-sm text-[#8061FF] hover:underline"
                  title={eventDisplay}
                >
                  {eventDisplay}
                </Link>
              ) : (
                <span className="text-sm italic text-gray-400">No event</span>
              )}
            </RecordDetailRow>

            {leadCustomFields.map(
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
                              await patchLead({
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

            <RecordDetailRow icon={HiOutlineMapPin} label="Address">
              <EditableRecordValue
                value={lead.address || ""}
                canEdit={canEdit}
                isEmpty={!lead.address}
                emptyLabel="Set street address…"
                onSave={async (next) => {
                  await patchLead({ address: next.trim() });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={HiOutlineMapPin} label="Location">
              <EditableRecordValue
                value={locationText}
                canEdit={canEdit}
                isEmpty={!locationText}
                emptyLabel="Set city, state, country…"
                onSave={async (next) => {
                  await patchLead({
                    ...parseLocationInput(next),
                    location_source: "contact",
                  });
                }}
              />
            </RecordDetailRow>

            {ipLocationText ? (
              <RecordDetailRow icon={HiOutlineMapPin} label="Approx. location (IP)">
                <EditableRecordValue
                  value={ipLocationText}
                  canEdit={false}
                  copyValue={ipLocationText}
                />
              </RecordDetailRow>
            ) : null}

            <RecordDetailRow icon={FaFacebook} label="Facebook">
              <EditableRecordValue
                value={lead.facebook_url || ""}
                canEdit={canEdit}
                isEmpty={!lead.facebook_url}
                emptyLabel="Set Facebook…"
                asLink={!!lead.facebook_url}
                href={
                  lead.facebook_url
                    ? normalizeUrlInput(lead.facebook_url)
                    : undefined
                }
                onSave={async (next) => {
                  await patchLead({
                    facebook_url: next.trim()
                      ? normalizeUrlInput(next)
                      : "",
                  });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={FaLinkedinIn} label="LinkedIn">
              <EditableRecordValue
                value={lead.linkedin_url || ""}
                canEdit={canEdit}
                isEmpty={!lead.linkedin_url}
                emptyLabel="Set LinkedIn…"
                asLink={!!lead.linkedin_url}
                href={
                  lead.linkedin_url
                    ? normalizeUrlInput(lead.linkedin_url)
                    : undefined
                }
                onSave={async (next) => {
                  await patchLead({
                    linkedin_url: next.trim()
                      ? normalizeUrlInput(next)
                      : "",
                  });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={FaXTwitter} label="Twitter">
              <EditableRecordValue
                value={lead.twitter_url || ""}
                canEdit={canEdit}
                isEmpty={!lead.twitter_url}
                emptyLabel="Set Twitter…"
                asLink={!!lead.twitter_url}
                href={
                  lead.twitter_url
                    ? normalizeUrlInput(lead.twitter_url)
                    : undefined
                }
                onSave={async (next) => {
                  await patchLead({
                    twitter_url: next.trim()
                      ? normalizeUrlInput(next)
                      : "",
                  });
                }}
              />
            </RecordDetailRow>

            <RecordDetailRow icon={FaInstagram} label="Instagram">
              <EditableRecordValue
                value={lead.instagram_url || ""}
                canEdit={canEdit}
                isEmpty={!lead.instagram_url}
                emptyLabel="Set Instagram…"
                asLink={!!lead.instagram_url}
                href={
                  lead.instagram_url
                    ? normalizeUrlInput(lead.instagram_url)
                    : undefined
                }
                onSave={async (next) => {
                  await patchLead({
                    instagram_url: next.trim()
                      ? normalizeUrlInput(next)
                      : "",
                  });
                }}
              />
            </RecordDetailRow>
              </div>
            ) : null}

          <button
            type="button"
            onClick={() => setShowAllDetails((open) => !open)}
            className="mt-2 text-xs font-medium text-[#8061FF] hover:underline"
          >
            {showAllDetails ? "Show less" : "View more"}
          </button>
          </div>
      </div>
    </RecordSidebarShell>
  );
}
