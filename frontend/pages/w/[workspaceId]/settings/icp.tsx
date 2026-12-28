import { useMemo, useState, type ReactElement } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Loader2, Plus, Sparkles, Trash2, Users } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CharCount } from "@/components/ui/char-count";
import { IcpEditor, Panel } from "@/components/outbound/outbound-ui";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { cn } from "@/lib/utils";
import {
  ICP_TEXT_LIMIT,
  EMPTY_ICP_DRAFT,
  errorMessage,
  listResults,
  normalizeIcpDraft,
  outbound,
  type Icp,
  type IcpDraft,
  type IcpPreview,
} from "@/lib/outbound";
import { useAccess } from "@/lib/permissions";
import { ViewOnlyNotice } from "@/components/settings/view-only-notice";

/** `"new"` while creating, an ICP id while editing, null when nothing is open. */
type Editing = "new" | string | null;

function IcpSettingsPage() {
  const access = useAccess();
  const canCreate = access.can("segments", "create");
  const canEdit = access.can("segments", "edit");
  const canDelete = access.can("segments", "delete");
  const workspaceId = useWorkspaceId();
  const { data, error, isLoading, mutate } = useSWR(
    workspaceId ? ["outbound-icps", workspaceId] : null,
    () => outbound.listIcps(workspaceId as string),
  );
  const icps = useMemo(() => listResults<Icp>(data).map(normalizeIcpDraft), [data]);

  const [editing, setEditing] = useState<Editing>(null);
  const [draft, setDraft] = useState<IcpDraft>(EMPTY_ICP_DRAFT);
  const [saving, setSaving] = useState(false);
  const [describeText, setDescribeText] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [previews, setPreviews] = useState<Record<string, IcpPreview | "loading">>({});

  const openNew = () => {
    setDraft(EMPTY_ICP_DRAFT);
    setEditing("new");
  };
  const openEdit = (icp: Icp) => {
    setDraft(normalizeIcpDraft(icp));
    setEditing(icp.id);
  };

  const save = async () => {
    if (!workspaceId) return;
    if (!draft.name.trim()) {
      toast.error("Give the ICP a name");
      return;
    }
    setSaving(true);
    try {
      if (editing === "new") {
        await outbound.createIcp(workspaceId, { ...draft, source: "user" });
      } else if (editing) {
        await outbound.updateIcp(workspaceId, editing, draft);
      }
      await mutate();
      setEditing(null);
      toast.success("ICP saved");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the ICP"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (icp: Icp) => {
    if (!workspaceId) return;
    try {
      await outbound.deleteIcp(workspaceId, icp.id);
      await mutate();
      if (editing === icp.id) setEditing(null);
      toast.success("ICP deleted");
    } catch (err) {
      toast.error(errorMessage(err, "Could not delete the ICP. It may be used by a campaign."));
    }
  };

  const toggleActive = async (icp: Icp) => {
    if (!workspaceId) return;
    try {
      await outbound.updateIcp(workspaceId, icp.id, { is_active: !icp.is_active });
      await mutate();
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the ICP"));
    }
  };

  const draftFromText = async () => {
    if (!workspaceId || !describeText.trim()) return;
    setDrafting(true);
    try {
      const d = await outbound.icpFromText(workspaceId, describeText.trim());
      setDraft(normalizeIcpDraft(d));
      setEditing("new");
      setDescribeText("");
    } catch (err) {
      toast.error(errorMessage(err, "Could not turn that into an ICP"));
    } finally {
      setDrafting(false);
    }
  };

  const preview = async (icp: Icp) => {
    if (!workspaceId) return;
    setPreviews((p) => ({ ...p, [icp.id]: "loading" }));
    try {
      const res = await outbound.previewIcp(workspaceId, icp.id);
      setPreviews((p) => ({ ...p, [icp.id]: res }));
    } catch (err) {
      setPreviews((p) => {
        const next = { ...p };
        delete next[icp.id];
        return next;
      });
      toast.error(errorMessage(err, "Could not preview this ICP"));
    }
  };

  return (
    <SettingsLayout activeSection="/settings/icp">
      <div className="mx-auto w-full max-w-4xl space-y-6 p-6 pb-24 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-foreground">
              Ideal customer profiles
            </h1>
            <p className="mt-1.5 text-sm text-gray-600">
              The people autopilot searches for. Each campaign targets one ICP.
            </p>
          </div>
          {canCreate ? (
            <Button className="gap-1.5" onClick={openNew}>
              <Plus className="h-4 w-4" /> New ICP
            </Button>
          ) : null}
        </div>
        {!canEdit ? <ViewOnlyNotice who="admins and members" /> : null}

        {canCreate ? (
        <Panel title="Describe an ICP in words" description="We turn it into filters you can review before saving.">
          <Textarea
            aria-label="Describe your ideal customer"
            rows={3}
            value={describeText}
            onChange={(e) => setDescribeText(e.target.value)}
            placeholder="Founders and heads of growth at seed to Series B fintech startups in Europe"
            aria-invalid={describeText.length > ICP_TEXT_LIMIT}
            className={describeText.length > ICP_TEXT_LIMIT ? "border-red-300 focus-visible:ring-red-200" : undefined}
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            <CharCount value={describeText} limit={ICP_TEXT_LIMIT} />
            <Button variant="outline" className="gap-2" disabled={drafting || !describeText.trim() || describeText.length > ICP_TEXT_LIMIT} onClick={() => void draftFromText()}>
              {drafting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {drafting ? "Building…" : "Build ICP"}
            </Button>
          </div>
        </Panel>
        ) : null}

        {editing ? (
          <Panel title={editing === "new" ? "New ICP" : "Edit ICP"}>
            <IcpEditor value={draft} onChange={setDraft} idPrefix="settings-icp" />
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button disabled={saving} onClick={() => void save()}>
                {saving ? "Saving…" : "Save ICP"}
              </Button>
            </div>
          </Panel>
        ) : null}

        {error ? (
          <p className="text-sm text-red-700">Couldn&apos;t load ICPs. Refresh and try again.</p>
        ) : isLoading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : !icps.length ? (
          <p className="rounded-xl border border-dashed border-gray-200 p-8 text-center text-sm text-gray-500">
            No ICPs yet. Analyse your website in Company profile, describe one above, or create one manually.
          </p>
        ) : (
          <div className="space-y-3">
            {icps.map((icp) => {
              const pv = previews[icp.id];
              return (
                <div
                  key={icp.id}
                  className={cn(
                    "rounded-xl border bg-white p-4 dark:bg-card",
                    icp.is_active ? "border-gray-200 dark:border-border" : "border-dashed border-gray-200 opacity-70",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-gray-900 dark:text-foreground">{icp.name}</h3>
                        {icp.source === "website_ai" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700">
                            <Sparkles className="h-3 w-3" /> AI suggested
                          </span>
                        ) : null}
                        {icp.is_exhausted ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                            All matches contacted
                          </span>
                        ) : null}
                        {!icp.is_active ? (
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-600">Inactive</span>
                        ) : null}
                      </div>
                      {icp.description ? <p className="mt-1 text-xs text-gray-500">{icp.description}</p> : null}
                      <p className="mt-2 text-xs text-gray-600">
                        {[
                          icp.filters.person_titles.slice(0, 4).join(", "),
                          icp.filters.organization_industries.slice(0, 3).join(", "),
                          icp.filters.organization_locations.slice(0, 3).join(", "),
                        ]
                          .filter(Boolean)
                          .join(" · ") || "No filters yet"}
                      </p>
                      {pv && pv !== "loading" ? (
                        <p className="mt-2 text-xs font-medium text-gray-800 dark:text-foreground">
                          ~{pv.total.toLocaleString()} matching people
                        </p>
                      ) : icp.estimated_total != null ? (
                        <p className="mt-2 text-xs text-gray-500">~{icp.estimated_total.toLocaleString()} matching people</p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <Button size="sm" variant="outline" className="gap-1" disabled={pv === "loading"} onClick={() => void preview(icp)}>
                        {pv === "loading" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Users className="h-3.5 w-3.5" />}
                        Preview
                      </Button>
                      {canEdit ? (
                      <>
                      <Button size="sm" variant="outline" onClick={() => openEdit(icp)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void toggleActive(icp)}>
                        {icp.is_active ? "Deactivate" : "Activate"}
                      </Button>
                      </>
                      ) : null}
                      {canDelete ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${icp.name}`}
                        className="text-gray-500 hover:text-red-600"
                        onClick={() => void remove(icp)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </SettingsLayout>
  );
}

IcpSettingsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};

export default IcpSettingsPage;
