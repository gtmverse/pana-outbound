// event-management/frontend/components/leads/lead-basic-form.tsx
import { useState, useEffect } from "react";
import apiClient from "@/lib/apiClient";
import { HiOutlineChevronDown, HiOutlineSparkles } from "react-icons/hi2";
import { ButtonLoader } from "@/components/ui/loader";
import toast from "react-hot-toast";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { PhoneCountryCodeSelect } from "@/components/ui/phone-country-code-select";
import {
  DEFAULT_PHONE_COUNTRY_ISO,
  combinePhoneForApiFromIso,
  parsePhoneForForm,
} from "@/lib/phoneDialCodes";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import { useLeadSources } from "@/hooks/useLeadSources";
import { leadSourceLabel } from "@/lib/leadSource";
import { statusLabel, statusPillClass } from "@/lib/lead-statuses";
import {
  PANA_LIFECYCLE_STAGES,
  panaLifecycleLabel,
  panaLifecyclePillClass,
} from "@/lib/panaLifecycle";
import {
  LeadFormSection,
  LEAD_FORM_LABEL_CLASS,
  leadFormInputClass,
  leadFormSelectButtonClass,
} from "@/components/leads/lead-form-ui";
import { UserAvatar } from "@/components/ui/user-avatar";
import { cn } from "@/lib/utils";
import { LeadEnrichConflictsDialog } from "@/components/leads/lead-enrich-conflicts-dialog";
import {
  mergeEnrichFields,
  type EnrichConflictResolution,
  type LeadEnrichMergeFieldKey,
} from "@/lib/mergeEnrichFields";
import { hasLeadEnrichMatchKeys } from "@/lib/leadContactEnrich";
import { suggestLeadEvent } from "@/lib/suggestLeadEvent";

interface LeadBasicFormProps {
  formData: any;
  updateFormData: (updates: any) => void;
  workspaceId?: string;
  errors?: Record<string, boolean>;
  /** Lifecycle lives on WorkspaceContact; edit form + overview can set it. */
  showLifecycle?: boolean;
  /** Called once with the event running today (by date, then the user's timezone), if any. */
  onSuggestEvent?: (eventId: string) => void;
}

export function LeadBasicForm({
  formData,
  updateFormData,
  workspaceId,
  errors = {},
  showLifecycle = false,
  onSuggestEvent,
}: LeadBasicFormProps) {
  const [displayNameAuto, setDisplayNameAuto] = useState(true);
  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichConflictsOpen, setEnrichConflictsOpen] = useState(false);
  const [pendingEnriched, setPendingEnriched] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [enrichConflicts, setEnrichConflicts] = useState<
    ReturnType<typeof mergeEnrichFields>["conflicts"]
  >([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [loadingTeamMembers, setLoadingTeamMembers] = useState(false);

  const [phoneCountryIso, setPhoneCountryIso] = useState(
    DEFAULT_PHONE_COUNTRY_ISO,
  );
  const [phoneNational, setPhoneNational] = useState("");

  const { statuses, statusMap } = useLeadStatuses(workspaceId);
  const { sources: leadSources } = useLeadSources();
  const currentSource = formData.source || "manual";
  const currentSourceLabel =
    leadSources.find((s) => s.value === currentSource)?.label ||
    leadSourceLabel(currentSource);
  const statusOptions =
    statuses.length > 0
      ? statuses.map((s) => ({ value: s.slug, label: s.name }))
      : [{ value: "new", label: "New" }];
  const currentStatusPill = statusPillClass(formData.status, statusMap);
  const currentLifecycle =
    (formData.pana_lifecycle_stage || "contact").trim().toLowerCase() ||
    "contact";
  const currentLifecyclePillClass = panaLifecyclePillClass(currentLifecycle);

  useEffect(() => {
    // Skip values we just produced from the inputs; re-parsing a partial number
    // can resolve to a different country and loop back, making the field flicker.
    if (
      formData.phone ===
      combinePhoneForApiFromIso(phoneCountryIso, phoneNational)
    ) {
      return;
    }
    if (formData.phone) {
      const { iso2, national } = parsePhoneForForm(formData.phone);
      setPhoneCountryIso(iso2);
      setPhoneNational(national);
    }
  }, [formData.phone]);

  useEffect(() => {
    const fullPhone = combinePhoneForApiFromIso(phoneCountryIso, phoneNational);
    if (fullPhone !== formData.phone) {
      updateFormData({ phone: fullPhone });
    }
  }, [phoneCountryIso, phoneNational]);

  useEffect(() => {
    if (workspaceId) {
      fetchEvents();
      fetchTeamMembers();
    }
  }, [workspaceId]);

  async function fetchEvents() {
    try {
      setLoadingEvents(true);
      const response = await apiClient.get(`/v1/${workspaceId}/events/`);
      const data = response.results || response.data || response;

      const list: any = Array.isArray(data)
        ? data
        : data && Array.isArray(data.results)
          ? data.results
          : [];
      setEvents(list);
      const suggested = onSuggestEvent ? suggestLeadEvent(list) : null;
      if (suggested) onSuggestEvent?.(suggested.id);
    } catch (error) {
      console.error("Failed to fetch events", error);
      setEvents([]);
    } finally {
      setLoadingEvents(false);
    }
  }

  async function fetchTeamMembers() {
    try {
      setLoadingTeamMembers(true);
      const response = await apiClient.getWorkspaceMembers(workspaceId);
      const data = response.results || response.data || response;

      if (Array.isArray(data)) {
        setTeamMembers(data);
      } else if (data && Array.isArray(data.results)) {
        setTeamMembers(data.results);
      } else {
        setTeamMembers([]);
      }
    } catch (error) {
      console.error("Failed to fetch team members", error);
      setTeamMembers([]);
    } finally {
      setLoadingTeamMembers(false);
    }
  }

  const hasEnrichMatchKeys = hasLeadEnrichMatchKeys(formData);

  const applyEnrichUpdates = (
    enriched: Record<string, unknown>,
    conflictResolutions?: Partial<
      Record<LeadEnrichMergeFieldKey, EnrichConflictResolution>
    >,
    options?: { silent?: boolean },
  ) => {
    const result = mergeEnrichFields(
      formData,
      enriched,
      conflictResolutions,
    );

    if (Object.keys(result.updates).length > 0) {
      updateFormData(result.updates);
      const phone = result.updates.phone;
      if (typeof phone === "string" && phone.trim()) {
        const { iso2, national } = parsePhoneForForm(phone);
        setPhoneCountryIso(iso2);
        setPhoneNational(national);
      }
      setDisplayNameAuto(false);
    }

    if (options?.silent) return;

    const filledLabel =
      result.filled === 1 ? "1 field" : `${result.filled} fields`;
    if (result.filled > 0) {
      toast.success(`Enriched ${filledLabel}.`);
    } else {
      toast.success("No new fields to update from enrich.");
    }
  };

  const handleEnrichConflictsApply = (
    resolutions: Partial<
      Record<LeadEnrichMergeFieldKey, EnrichConflictResolution>
    >,
  ) => {
    if (!pendingEnriched) return;
    applyEnrichUpdates(pendingEnriched, resolutions);
    setEnrichConflictsOpen(false);
    setPendingEnriched(null);
    setEnrichConflicts([]);
  };

  const handleEnrichConflictsCancel = () => {
    setEnrichConflictsOpen(false);
    setPendingEnriched(null);
    setEnrichConflicts([]);
    toast.success("Kept your existing values for conflicting fields.");
  };

  const handleEnrich = async () => {
    if (!hasEnrichMatchKeys) {
      toast.error(
        "Please enter an email, name, company, or LinkedIn URL first",
      );
      return;
    }

    try {
      setEnriching(true);
      const response = await apiClient.post(
        `/v1/${workspaceId}/leads/enrich/`,
        {
          email: formData.email?.trim() || undefined,
          first_name: formData.first_name?.trim() || undefined,
          last_name: formData.last_name?.trim() || undefined,
          display_name: formData.display_name?.trim() || undefined,
          company: formData.company?.trim() || undefined,
          job_title: formData.job_title?.trim() || undefined,
          website: formData.website?.trim() || undefined,
          linkedin_url: formData.linkedin_url?.trim() || undefined,
        },
      );

      const data = response.data || response;
      if (data) {
        const preview = mergeEnrichFields(formData, data);
        if (preview.conflicts.length > 0) {
          setPendingEnriched(data);
          setEnrichConflicts(preview.conflicts);
          if (preview.filled > 0) {
            applyEnrichUpdates(data, {}, { silent: true });
            const filledLabel =
              preview.filled === 1 ? "1 field" : `${preview.filled} fields`;
            toast.success(
              `Enriched ${filledLabel}. Review ${preview.conflicts.length} conflicting ${preview.conflicts.length === 1 ? "field" : "fields"}.`,
            );
          }
          setEnrichConflictsOpen(true);
        } else {
          applyEnrichUpdates(data);
        }
      }
    } catch (error) {
      console.error("Enrichment failed", error);
      toast.error(error.message || "Failed to enrich lead data");
    } finally {
      setEnriching(false);
    }
  };

  const handleFirstNameChange = (e) => {
    const firstName = e.target.value;
    updateFormData({ first_name: firstName });

    if (displayNameAuto) {
      const fullName = [firstName, formData.last_name]
        .filter(Boolean)
        .join(" ");
      updateFormData({ display_name: fullName });
    }
  };

  const handleLastNameChange = (e) => {
    const lastName = e.target.value;
    updateFormData({ last_name: lastName });

    if (displayNameAuto) {
      const fullName = [formData.first_name, lastName]
        .filter(Boolean)
        .join(" ");
      updateFormData({ display_name: fullName });
    }
  };

  const handlePhoneNationalChange = (e) => {
    const digits = e.target.value.replace(/\D/g, "");
    setPhoneNational(digits.slice(0, 15));
  };

  return (
    <>
      <LeadEnrichConflictsDialog
        open={enrichConflictsOpen}
        conflicts={enrichConflicts}
        onCancel={handleEnrichConflictsCancel}
        onApply={handleEnrichConflictsApply}
      />
      <LeadFormSection
        title="Basic Information"
        description="Contact details and assignment"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={LEAD_FORM_LABEL_CLASS}>
              First Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={formData.first_name}
              onChange={handleFirstNameChange}
              placeholder="Enter first name"
              className={leadFormInputClass(!!errors.first_name)}
            />
          </div>
          <div>
            <label className={LEAD_FORM_LABEL_CLASS}>Last Name</label>
            <input
              type="text"
              value={formData.last_name}
              onChange={handleLastNameChange}
              placeholder="Enter last name"
              className={leadFormInputClass()}
            />
          </div>
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>
            Display Name <span className="text-red-500">*</span>
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={formData.display_name}
              onChange={(e) => {
                updateFormData({ display_name: e.target.value });
                setDisplayNameAuto(false);
              }}
              placeholder="Display name"
              className={leadFormInputClass(!!errors.display_name)}
            />
            <button
              type="button"
              onClick={() => {
                const fullName = [formData.first_name, formData.last_name]
                  .filter(Boolean)
                  .join(" ");
                updateFormData({ display_name: fullName });
                setDisplayNameAuto(true);
              }}
              className="h-9 shrink-0 rounded-md border border-gray-200 px-3 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50"
            >
              Auto
            </button>
          </div>
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Email</label>
          <input
            type="email"
            value={formData.email}
            onChange={(e) => updateFormData({ email: e.target.value })}
            placeholder="Enter email address"
            className={leadFormInputClass(!!errors.email)}
          />
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Phone Number</label>
          <div className="flex gap-2">
            <PhoneCountryCodeSelect
              value={phoneCountryIso}
              onValueChange={setPhoneCountryIso}
              triggerClassName="h-9 w-[150px] text-sm"
            />
            <input
              type="tel"
              value={phoneNational}
              onChange={handlePhoneNationalChange}
              placeholder="Phone number"
              className={leadFormInputClass()}
            />
          </div>
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>
            Company <span className="text-red-500">*</span>
          </label>
          {/* Enrich finds the email from First Name + Company. */}
          <div className="flex gap-2">
            <input
              type="text"
              value={formData.company}
              onChange={(e) => updateFormData({ company: e.target.value })}
              placeholder="Enter company name"
              className={leadFormInputClass(!!errors.company)}
            />
            <button
              type="button"
              onClick={handleEnrich}
              disabled={enriching || !hasEnrichMatchKeys}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-primary/25 bg-primary/10 px-3 text-xs font-medium text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {enriching ? (
                <ButtonLoader />
              ) : (
                <HiOutlineSparkles className="h-3.5 w-3.5" />
              )}
              Enrich
            </button>
          </div>
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Job Title</label>
          <input
            type="text"
            value={formData.job_title}
            onChange={(e) => updateFormData({ job_title: e.target.value })}
            placeholder="Enter job title"
            className={leadFormInputClass()}
          />
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Website</label>
          <input
            type="url"
            value={formData.website || ""}
            onChange={(e) => updateFormData({ website: e.target.value })}
            placeholder="https://example.com"
            className={leadFormInputClass()}
          />
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Event</label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={loadingEvents}
                className={leadFormSelectButtonClass(loadingEvents)}
              >
                <span className="truncate text-sm">
                  {loadingEvents
                    ? "Loading events..."
                    : formData.event
                      ? events.find((e) => e.id === formData.event)?.name ||
                        "Choose an event (optional)"
                      : "Choose an event (optional)"}
                </span>
                <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
              <DropdownMenuRadioGroup
                value={formData.event || ""}
                onValueChange={(value) => updateFormData({ event: value })}
              >
                <DropdownMenuRadioItem value="">
                  <span className="text-gray-500">None</span>
                </DropdownMenuRadioItem>
                {events.map((event) => (
                  <DropdownMenuRadioItem key={event.id} value={event.id}>
                    {event.name} ({event.start_date?.split("T")[0]})
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Assign to Sales Rep</label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={loadingTeamMembers}
                className={cn(
                  leadFormSelectButtonClass(loadingTeamMembers),
                  "gap-2",
                )}
              >
                {(() => {
                  const selectedMember = formData.assigned_to_id
                    ? teamMembers.find(
                        (m) => m.user === formData.assigned_to_id,
                      )
                    : null;
                  const selectedLabel = loadingTeamMembers
                    ? "Loading team members..."
                    : selectedMember
                      ? selectedMember.user_name ||
                        selectedMember.user_email ||
                        "Unassigned"
                      : "Unassigned";
                  return (
                    <>
                      <UserAvatar
                        name={selectedMember?.user_name || "Unassigned"}
                        email={selectedMember?.user_email}
                        toneSeed={
                          selectedMember?.user_email ||
                          selectedMember?.user_name
                        }
                        src={selectedMember?.user_avatar_url}
                        size="sm"
                        className={cn(
                          "h-6 w-6 shrink-0",
                          !selectedMember && "opacity-60",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate text-left text-sm">
                        {selectedLabel}
                      </span>
                    </>
                  );
                })()}
                <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
              <DropdownMenuRadioGroup
                value={formData.assigned_to_id || ""}
                onValueChange={(value) =>
                  updateFormData({ assigned_to_id: value })
                }
              >
                <DropdownMenuRadioItem value="" className="gap-2">
                  <UserAvatar
                    name="Unassigned"
                    size="xs"
                    className="shrink-0 opacity-60"
                  />
                  <span className="text-gray-500">Unassigned</span>
                </DropdownMenuRadioItem>
                {teamMembers.map((member) => (
                  <DropdownMenuRadioItem
                    key={member.user}
                    value={member.user}
                    className="gap-2"
                  >
                    <UserAvatar
                      name={member.user_name || member.user_email}
                      email={member.user_email}
                      toneSeed={member.user_email || member.user_name}
                      src={member.user_avatar_url}
                      size="xs"
                      className="shrink-0"
                    />
                    <span className="min-w-0 truncate">
                      {member.user_name} ({member.user_email})
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Status</label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={leadFormSelectButtonClass()}>
                <span
                  className={currentStatusPill.className}
                  style={currentStatusPill.style}
                >
                  {statusLabel(formData.status, statusMap)}
                </span>
                <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-[var(--radix-dropdown-menu-trigger-width)]"
            >
              <DropdownMenuRadioGroup
                value={formData.status || statusOptions[0]?.value || "new"}
                onValueChange={(value) => updateFormData({ status: value })}
              >
                {statusOptions.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value}>
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {showLifecycle ? (
          <div>
            <label className={LEAD_FORM_LABEL_CLASS}>Lifecycle</label>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className={leadFormSelectButtonClass()}>
                  <span className={currentLifecyclePillClass}>
                    {panaLifecycleLabel(currentLifecycle)}
                  </span>
                  <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-[var(--radix-dropdown-menu-trigger-width)]"
              >
                <DropdownMenuRadioGroup
                  value={currentLifecycle}
                  onValueChange={(value) =>
                    updateFormData({ pana_lifecycle_stage: value })
                  }
                >
                  {PANA_LIFECYCLE_STAGES.map((option) => (
                    <DropdownMenuRadioItem
                      key={option.value}
                      value={option.value}
                    >
                      {option.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Source</label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={leadFormSelectButtonClass()}>
                <span className="truncate text-sm">
                  {currentSourceLabel}
                </span>
                <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="max-h-64 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto"
            >
              <DropdownMenuRadioGroup
                value={currentSource}
                onValueChange={(value) => updateFormData({ source: value })}
              >
                {leadSources.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value}>
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

      </LeadFormSection>

      <LeadFormSection
        title="Social Profiles"
        description="Links to social accounts"
      >
        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>LinkedIn URL</label>
          <input
            type="url"
            value={formData.linkedin_url || ""}
            onChange={(e) => updateFormData({ linkedin_url: e.target.value })}
            placeholder="https://linkedin.com/in/username"
            className={leadFormInputClass()}
          />
        </div>
        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Twitter URL</label>
          <input
            type="url"
            value={formData.twitter_url || ""}
            onChange={(e) => updateFormData({ twitter_url: e.target.value })}
            placeholder="https://twitter.com/username"
            className={leadFormInputClass()}
          />
        </div>
        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Instagram URL</label>
          <input
            type="url"
            value={formData.instagram_url || ""}
            onChange={(e) =>
              updateFormData({ instagram_url: e.target.value })
            }
            placeholder="https://instagram.com/username"
            className={leadFormInputClass()}
          />
        </div>
        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Facebook URL</label>
          <input
            type="url"
            value={formData.facebook_url || ""}
            onChange={(e) => updateFormData({ facebook_url: e.target.value })}
            placeholder="https://facebook.com/username"
            className={leadFormInputClass()}
          />
        </div>
      </LeadFormSection>
    </>
  );
}
