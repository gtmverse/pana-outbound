// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { Users } from "lucide-react";
import { Switch } from "@/components/ui/switch";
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
import { InlineLoader } from "@/components/ui/loader";
import { apiClient } from "@/lib/apiClient";
import {
  LEADS_FILTER_DEFAULTS,
  PREDEFINED_LEADS_VIEW_IDS,
  PREDEFINED_LEADS_VIEWS,
  isPredefinedLeadsViewId,
  leadsListingFromPreferences,
  resolvePredefinedLeadsViewFilters,
} from "@/lib/leads-table-views";

/**
 * Build campaign.audience_filter from a Contacts list view (preset or saved).
 */
export function audienceFilterFromLeadsView(view, { userId } = {}) {
  if (!view?.id) return {};

  let filters = { ...LEADS_FILTER_DEFAULTS };
  if (isPredefinedLeadsViewId(view.id)) {
    filters = resolvePredefinedLeadsViewFilters(view.id, { userId });
    // Persist a concrete assignee id so send-time freeze does not depend on "mine".
    if (
      view.id === PREDEFINED_LEADS_VIEW_IDS.MY_LEADS &&
      userId
    ) {
      filters = { ...filters, assigned_to: String(userId) };
    }
  } else if (view.filters && typeof view.filters === "object") {
    filters = { ...LEADS_FILTER_DEFAULTS, ...view.filters };
  }

  const out = {
    view_id: String(view.id),
    view_title: view.title || "Leads view",
  };

  for (const [key, value] of Object.entries(filters)) {
    if (key === "flt") continue;
    if (value == null || value === "" || value === "all") continue;
    out[key] = value;
  }

  const flt = view.filters?.flt ?? filters.flt;
  if (Array.isArray(flt) && flt.length) {
    out.flt = flt;
  } else if (typeof flt === "string" && flt.trim()) {
    out.flt = [flt.trim()];
  }

  const search = view.search ?? filters.search;
  if (typeof search === "string" && search.trim()) {
    out.search = search.trim();
  }

  return out;
}

function SampleLeadsTable({ sample = [], count, requireConsent }) {
  if (!sample.length) {
    return (
      <div className="py-6 text-center space-y-1">
        <p className="text-sm text-muted-foreground">
          No matching leads for this view
          {typeof count === "number" ? ` (${count})` : ""}.
        </p>
        {requireConsent ? (
          <p className="text-xs text-muted-foreground">
            Consent is required — turn off the consent toggle to include leads
            without marketing consent, or pick another view.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-record-detail-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Name</th>
            <th className="px-3 py-2 font-medium">Email</th>
            <th className="px-3 py-2 font-medium">Company</th>
            <th className="px-3 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {sample.map((lead) => (
            <tr key={lead.id || lead.email}>
              <td className="px-3 py-2">{lead.display_name || "—"}</td>
              <td className="px-3 py-2 text-muted-foreground">{lead.email}</td>
              <td className="px-3 py-2">{lead.company || "—"}</td>
              <td className="px-3 py-2 capitalize">{lead.status || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Pick a Contacts list view and preview sample leads for a broadcast.
 */
export function BroadcastAudiencePanel({
  workspaceId,
  userId,
  campaign,
  canManage = true,
  onSelectView,
  onRequireConsentChange,
}) {
  const selectedViewId =
    campaign?.audience_filter?.view_id || PREDEFINED_LEADS_VIEWS[0].id;

  const { data: prefsData, isLoading: loadingPrefs } = useSWR(
    workspaceId ? `ui-prefs-leads-${workspaceId}` : null,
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

  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const didInitView = useRef(false);
  const previewSeq = useRef(0);

  const loadPreview = useCallback(async () => {
    if (!workspaceId || !campaign?.id) return;
    const seq = ++previewSeq.current;
    setLoadingPreview(true);
    try {
      const data = await apiClient.previewCampaignAudience(
        workspaceId,
        campaign.id,
      );
      if (seq === previewSeq.current) {
        setPreview(data);
      }
    } catch {
      if (seq === previewSeq.current) {
        setPreview(null);
      }
    } finally {
      if (seq === previewSeq.current) {
        setLoadingPreview(false);
      }
    }
  }, [workspaceId, campaign?.id]);

  // Ensure a view filter is persisted, then load sample leads once.
  useEffect(() => {
    if (!workspaceId || !campaign?.id || !canManage || !onSelectView) return;
    if (loadingPrefs) return;
    if (didInitView.current) return;
    didInitView.current = true;

    let cancelled = false;
    (async () => {
      try {
        const existingId = campaign.audience_filter?.view_id;
        const view =
          (existingId && allViewsById.get(String(existingId))) ||
          PREDEFINED_LEADS_VIEWS[0];
        // Re-resolve filters so presets like "This Month" stay current.
        const filter = audienceFilterFromLeadsView(view, { userId });
        await onSelectView(filter);
        if (!cancelled) await loadPreview();
      } catch {
        if (!cancelled) await loadPreview();
      }
    })();

    return () => {
      cancelled = true;
    };
    // Intentionally run once per campaign after prefs load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, campaign?.id, loadingPrefs]);

  const handleSelect = async (viewId) => {
    if (!canManage || !onSelectView) return;
    const view = allViewsById.get(String(viewId));
    if (!view) return;
    const filter = audienceFilterFromLeadsView(view, { userId });
    setLoadingPreview(true);
    try {
      await onSelectView(filter);
      await loadPreview();
    } catch {
      setLoadingPreview(false);
    }
  };

  const handleConsentChange = async (checked) => {
    if (!onRequireConsentChange) return;
    setLoadingPreview(true);
    try {
      await onRequireConsentChange(checked);
      await loadPreview();
    } catch {
      setLoadingPreview(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-xl border border-record-detail-border bg-white p-4 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Audience</h2>
          <p className="text-sm text-muted-foreground">
            Choose a Contacts list view. The broadcast will email everyone who
            matches that view when you start sending.
          </p>
        </div>

        <div className="space-y-2 max-w-md">
          <Label htmlFor="broadcast-leads-view">Contacts view</Label>
          {loadingPrefs ? (
            <InlineLoader />
          ) : (
            <Select
              value={String(selectedViewId)}
              onValueChange={handleSelect}
              disabled={!canManage}
            >
              <SelectTrigger id="broadcast-leads-view">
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
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Switch
            id="broadcast-require-consent"
            checked={campaign?.require_consent !== false}
            disabled={!canManage}
            onCheckedChange={handleConsentChange}
          />
          <Label
            htmlFor="broadcast-require-consent"
            className="text-sm font-normal"
          >
            Only leads who gave marketing consent
          </Label>
        </div>
      </div>

      <div className="rounded-xl border border-record-detail-border bg-white p-4 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" />
              Sample leads
            </h2>
            <p className="text-sm text-muted-foreground">
              {preview
                ? `${preview.count ?? preview.recipient_count ?? 0} leads match this view`
                : "Preview of who will receive this broadcast"}
            </p>
          </div>
        </div>
        {loadingPreview ? (
          <InlineLoader />
        ) : (
          <SampleLeadsTable
            sample={preview?.sample || []}
            count={preview?.count ?? preview?.recipient_count}
            requireConsent={campaign?.require_consent !== false}
          />
        )}
      </div>
    </div>
  );
}
