// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { InlineLoader } from "@/components/ui/loader";
import { ConditionFilterBar } from "@/components/filters/ConditionFilterBar";
import { audienceFilterFromLeadsView } from "@/components/email-campaigns/BroadcastAudiencePanel";
import { apiClient } from "@/lib/apiClient";
import {
  LEAD_CONDITION_FIELDS,
  conditionsToQueryParams,
  decodeConditionToken,
} from "@/lib/filters";
import {
  PREDEFINED_LEADS_VIEWS,
  leadsListingFromPreferences,
} from "@/lib/leads-table-views";
import { useLeadSources } from "@/hooks/useLeadSources";
import { cn } from "@/lib/utils";

function tokensToConditions(flt) {
  const tokens = Array.isArray(flt) ? flt : flt ? [flt] : [];
  return tokens
    .map((token, i) => decodeConditionToken(String(token), `c${i}`))
    .filter(Boolean);
}

function preserveSequenceKeys(prev = {}, next = {}) {
  const out = { ...next };
  if ("exit_on_registration" in prev) {
    out.exit_on_registration = prev.exit_on_registration;
  }
  return out;
}

function ModeToggle({ mode, onChange, disabled }) {
  return (
    <div
      className="inline-flex rounded-lg border bg-muted/40 p-0.5"
      role="group"
      aria-label="Audience source"
    >
      {[
        { id: "view", label: "Contacts view" },
        { id: "custom", label: "Custom filters" },
      ].map((opt) => {
        const active = mode === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
              disabled && "opacity-50",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Audience picker: choose either a Contacts view OR custom filters (not both).
 */
export function CampaignAudienceFilter({
  value = {},
  onChange,
  events = [],
  statuses = [],
  hideConsent = false,
  workspaceId = null,
  userId = null,
  disabled = false,
  prioritizeViews = true,
  viewsOnly = false,
  hideSearch = false,
  hideConditions = false,
}: {
  value?: any;
  onChange?: (next: any) => void;
  events?: any[];
  statuses?: any[];
  hideConsent?: boolean;
  // The WhatsApp invite list is picked, not searched: it hides both of these so
  // the audience tab stays one screen. The email builder keeps them.
  hideSearch?: boolean;
  hideConditions?: boolean;
  // Spelled out because the defaults alone infer as `null`, which rejects the
  // ids every caller actually passes.
  workspaceId?: string | null;
  userId?: string | null;
  disabled?: boolean;
  prioritizeViews?: boolean;
  viewsOnly?: boolean;
}) {
  const { sources: apiLeadSources } = useLeadSources();
  const hasViewId = Boolean(value?.view_id);
  const [mode, setMode] = useState(() => {
    if (viewsOnly || prioritizeViews) {
      if (hasViewId) return "view";
      if (
        !viewsOnly &&
        value &&
        Object.keys(value).some((k) => !["exit_on_registration"].includes(k))
      ) {
        return "custom";
      }
      return "view";
    }
    return "custom";
  });

  useEffect(() => {
    if (viewsOnly) {
      if (mode !== "view") setMode("view");
      return;
    }
    if (!prioritizeViews) return;
    if (hasViewId && mode !== "view") setMode("view");
  }, [hasViewId, prioritizeViews, viewsOnly, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data: prefsData, isLoading: loadingPrefs } = useSWR(
    (prioritizeViews || viewsOnly) && workspaceId
      ? `ui-prefs-leads-${workspaceId}`
      : null,
    () => apiClient.getWorkspaceMemberUiPreferences(workspaceId),
  );

  const savedViews = useMemo(() => {
    const raw = leadsListingFromPreferences(prefsData?.ui_preferences).raw
      ?.views;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((v) => v?.id && v?.title)
      .map((v) => ({
        id: String(v.id),
        title: String(v.title),
        description: v.description ? String(v.description) : "",
        filters: v.filters && typeof v.filters === "object" ? v.filters : {},
        search: typeof v.search === "string" ? v.search : "",
      }));
  }, [prefsData]);

  const predefinedViews = useMemo(
    () =>
      PREDEFINED_LEADS_VIEWS.map((v) => ({
        ...v,
        filters: {},
        search: "",
      })),
    [],
  );

  const allViewsById = useMemo(() => {
    const map = new Map();
    for (const view of predefinedViews) map.set(String(view.id), view);
    for (const view of savedViews) map.set(String(view.id), view);
    return map;
  }, [predefinedViews, savedViews]);

  const selectedViewId = value?.view_id
    ? String(value.view_id)
    : String(PREDEFINED_LEADS_VIEWS[0]?.id || "");

  const updateField = (key, val, { clearView = true } = {}) => {
    const next = { ...value, [key]: val };
    if (clearView) {
      next.view_title = "Custom filters";
      delete next.view_id;
    }
    onChange(preserveSequenceKeys(value, next));
  };

  const updateCustom = (key, val) => updateField(key, val, { clearView: true });

  const conditions = useMemo(
    () => tokensToConditions(value.flt),
    [value.flt],
  );

  const handleConditionsChange = (nextConditions) => {
    const { flt } = conditionsToQueryParams(nextConditions);
    const next = {
      ...value,
      flt: Array.isArray(flt) && flt.length ? flt : [],
      view_title: "Custom filters",
    };
    delete next.view_id;
    onChange(preserveSequenceKeys(value, next));
  };

  const handleSelectView = (viewId) => {
    const view = allViewsById.get(String(viewId));
    if (!view) return;
    const filter = audienceFilterFromLeadsView(view, { userId });
    onChange(preserveSequenceKeys(value, filter));
  };

  const defaultViewId = String(predefinedViews[0]?.id || "");
  const resolvedViewId = allViewsById.has(selectedViewId)
    ? selectedViewId
    : defaultViewId;

  useEffect(() => {
    if (!viewsOnly || loadingPrefs || disabled) return;
    if (hasViewId && allViewsById.has(String(value.view_id))) return;
    const view = allViewsById.get(resolvedViewId) || predefinedViews[0];
    if (!view) return;
    onChange(
      preserveSequenceKeys(value, audienceFilterFromLeadsView(view, { userId })),
    );
  }, [
    viewsOnly,
    loadingPrefs,
    disabled,
    hasViewId,
    value?.view_id,
    resolvedViewId,
    userId,
    savedViews.length,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  const viewPicker = (
    <div className="space-y-1.5 max-w-md">
      {!viewsOnly ? (
        <Label htmlFor="audience-contacts-view">Contacts view</Label>
      ) : null}
      {loadingPrefs ? (
        <InlineLoader />
      ) : (
        <Select
          value={resolvedViewId}
          onValueChange={handleSelectView}
          disabled={disabled}
        >
          <SelectTrigger id="audience-contacts-view">
            <SelectValue placeholder="Select a view" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Built-in</SelectLabel>
              {predefinedViews.map((view) => (
                <SelectItem key={view.id} value={String(view.id)}>
                  {view.title}
                </SelectItem>
              ))}
            </SelectGroup>
            {savedViews.length > 0 ? (
              <SelectGroup>
                <SelectLabel>Saved</SelectLabel>
                {savedViews.map((view) => (
                  <SelectItem key={view.id} value={String(view.id)}>
                    {view.title}
                  </SelectItem>
                ))}
              </SelectGroup>
            ) : null}
          </SelectContent>
        </Select>
      )}
      <p className="text-xs text-muted-foreground">
        Same lists as Contacts. Manage saved views there.
      </p>
    </div>
  );

  const switchMode = (nextMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    if (nextMode === "view") {
      const view =
        allViewsById.get(selectedViewId) || predefinedViews[0] || null;
      if (view) {
        const filter = audienceFilterFromLeadsView(view, { userId });
        onChange(preserveSequenceKeys(value, filter));
      }
      return;
    }
    // Custom: drop view_id so enrollment uses only the filter fields.
    const next = { ...value, view_title: "Custom filters" };
    delete next.view_id;
    onChange(preserveSequenceKeys(value, next));
  };

  const customFilters = (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Event</Label>
          <Select
            value={value.event_id || "all"}
            onValueChange={(v) => updateCustom("event_id", v)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="All events" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All events</SelectItem>
              {events.map((ev) => (
                <SelectItem key={ev.id} value={ev.id}>
                  {ev.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Lead status</Label>
          <Select
            value={value.status || "all"}
            onValueChange={(v) => updateCustom("status", v)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {statuses.map((s) => (
                <SelectItem key={s.id || s.value} value={s.value || s.id}>
                  {s.label || s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Source</Label>
          <Select
            value={value.source || "all"}
            onValueChange={(v) => updateCustom("source", v)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="All sources" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sources</SelectItem>
              {apiLeadSources.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Assigned to</Label>
          <Select
            value={value.assigned_to || "all"}
            onValueChange={(v) => updateCustom("assigned_to", v)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="Anyone" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Anyone</SelectItem>
              <SelectItem value="mine">Assigned to me</SelectItem>
              <SelectItem value="unassigned">Unassigned</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Lifecycle</Label>
          <Select
            value={value.pana_lifecycle_stage || value.lifecycle || "all"}
            onValueChange={(v) => updateCustom("pana_lifecycle_stage", v)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="All stages" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All stages</SelectItem>
              <SelectItem value="contact">Contact</SelectItem>
              <SelectItem value="lead">Lead</SelectItem>
              <SelectItem value="demo_booked">Demo booked</SelectItem>
              <SelectItem value="opportunity">Opportunity</SelectItem>
              <SelectItem value="customer">Customer</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Attendee type</Label>
          <Select
            value={value.attendee_type || "all"}
            onValueChange={(v) => updateCustom("attendee_type", v)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="All types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="attendee">Attendee</SelectItem>
              <SelectItem value="exhibitor">Exhibitor</SelectItem>
              <SelectItem value="speaker">Speaker</SelectItem>
              <SelectItem value="sponsor">Sponsor</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>LinkedIn</Label>
          <Select
            value={value.has_linkedin || "all"}
            onValueChange={(v) => updateCustom("has_linkedin", v)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="All contacts" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All contacts</SelectItem>
              <SelectItem value="true">Has LinkedIn profile</SelectItem>
              <SelectItem value="false">No LinkedIn profile</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {hideSearch ? null : (
          <div className="space-y-2 sm:col-span-2">
            <Label>Search</Label>
            <Input
              value={value.search || ""}
              onChange={(e) => updateCustom("search", e.target.value)}
              placeholder="Name, email, company..."
              disabled={disabled}
            />
          </div>
        )}
      </div>

      {hideConditions ? null : (
        <div className="space-y-1.5">
          <Label>Condition filters</Label>
          <ConditionFilterBar
            fields={LEAD_CONDITION_FIELDS}
            conditions={conditions}
            onChange={handleConditionsChange}
          />
        </div>
      )}
    </div>
  );

  if (viewsOnly) {
    return viewPicker;
  }

  if (!prioritizeViews) {
    return (
      <div className="space-y-4">
        {customFilters}
        {!hideConsent ? (
          <div className="flex items-center gap-2">
            <Switch
              id="require-consent"
              checked={value.require_consent !== false}
              onCheckedChange={(checked) =>
                updateCustom("require_consent", checked)
              }
              disabled={disabled}
            />
            <Label htmlFor="require-consent" className="text-sm font-normal">
              Only leads who gave marketing consent
            </Label>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ModeToggle mode={mode} onChange={switchMode} disabled={disabled} />

      {mode === "view" ? viewPicker : customFilters}

      {!hideConsent ? (
        <div className="flex items-center gap-2">
          <Switch
            id="require-consent"
            checked={value.require_consent !== false}
            onCheckedChange={(checked) =>
              updateField("require_consent", checked, { clearView: false })
            }
            disabled={disabled}
          />
          <Label htmlFor="require-consent" className="text-sm font-normal">
            Only leads who gave marketing consent
          </Label>
        </div>
      ) : null}
    </div>
  );
}
