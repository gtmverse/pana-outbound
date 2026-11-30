import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Copy, Loader2, Plus, Sparkles, Star, Trash2 } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ICP_TABS,
  IcpProfileEditor,
  ProfileSummary,
  type IcpTab,
} from "@/components/settings/icp/icp-profile-editor";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import {
  createIcpProfile,
  deleteIcpProfile,
  emptyIcpProfile,
  icpLocations,
  listIcpProfiles,
  setDefaultIcpProfile,
  updateIcpProfile,
  validateIcpProfile,
  type IcpProfile,
  type IcpProfileDraft,
} from "@/lib/icpProfiles";
import { useRefreshIcpOptions } from "@/lib/icpOptions";

const NEW_ID = "__new__";

function draftFrom(profile: IcpProfile): IcpProfileDraft {
  return structuredClone(profile);
}

export default function IcpProfilesPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId: string | undefined = userData?.active_workspace?.id;
  const isAdmin = userData?.permissions?.is_workspace_admin === true;

  const {
    data: profiles,
    error: loadError,
    isLoading,
    mutate,
  } = useSWR(workspaceId ? ["icp-profiles", workspaceId] : null, () =>
    listIcpProfiles(workspaceId!),
  );

  const refreshOptions = useRefreshIcpOptions();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<IcpProfileDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<IcpTab>("Overview");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);

  // Select the default profile once loaded (or keep the current selection in sync).
  useEffect(() => {
    if (!profiles?.length || dirty) return;
    const current =
      profiles.find((p) => p.id === selectedId) ??
      profiles.find((p) => p.is_default) ??
      profiles[0];
    if (selectedId === NEW_ID) return;
    setSelectedId(current.id);
    setDraft(draftFrom(current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profiles]);

  const saved = useMemo(
    () => profiles?.find((p) => p.id === selectedId) ?? null,
    [profiles, selectedId],
  );

  const confirmDiscard = () => !dirty || confirm("Discard unsaved changes?");

  const select = (p: IcpProfile) => {
    if (p.id === selectedId || !confirmDiscard()) return;
    setSelectedId(p.id);
    setDraft(draftFrom(p));
    setDirty(false);
    setTab("Overview");
    setStatus(null);
  };

  const patch = (next: Partial<IcpProfileDraft>) => {
    setDraft((d) => (d ? { ...d, ...next } : d));
    setDirty(true);
    setStatus({ text: "Unsaved changes" });
  };

  const startNew = (base?: IcpProfileDraft) => {
    if (selectedId === NEW_ID && !base) {
      setTab("Overview");
      toast("Save or discard this new ICP before creating another.", { id: "icp-unsaved-new" });
      return;
    }
    if (!confirmDiscard()) return;
    const next = base
      ? { ...structuredClone(base), id: undefined, is_default: false, updated_at: null, name: `${base.name} copy` }
      : emptyIcpProfile();
    setSelectedId(NEW_ID);
    setDraft(next);
    setDirty(true);
    setTab("Overview");
    setStatus({ text: base ? "Duplicated · Save to keep changes" : "New profile · Save to keep changes" });
  };

  const save = async () => {
    if (!draft || !workspaceId) return;
    const error = validateIcpProfile(draft);
    if (error) {
      // Show the error where it's fixed, not only in the footer.
      setTab(/^Age/.test(error) ? "People" : /range/.test(error) ? "Company fit" : "Overview");
      setStatus({ text: error, error: true });
      toast.error(error);
      return;
    }
    setSaving(true);
    try {
      const result: IcpProfile =
        selectedId === NEW_ID || !selectedId
          ? await createIcpProfile(workspaceId, draft)
          : await updateIcpProfile(workspaceId, selectedId, draft);
      setSelectedId(result.id);
      setDraft(draftFrom(result));
      setDirty(false);
      setStatus({ text: "Saved" });
      toast.success("ICP saved");
      void refreshOptions(workspaceId);
      await mutate();
    } catch (err: any) {
      setStatus({ text: err?.message || "Could not save ICP", error: true });
      toast.error(err?.message || "Could not save ICP");
    } finally {
      setSaving(false);
    }
  };

  const makeDefault = async () => {
    if (!workspaceId || !saved) return;
    if (dirty) {
      setStatus({ text: "Save your changes before setting this as default.", error: true });
      return;
    }
    try {
      await setDefaultIcpProfile(workspaceId, saved.id);
      toast.success(`${saved.name} is now the default ICP`);
      await mutate();
    } catch (err: any) {
      toast.error(err?.message || "Could not set default");
    }
  };

  const remove = async () => {
    if (!workspaceId) return;
    if (selectedId === NEW_ID) {
      const fallback = profiles?.find((p) => p.is_default) ?? profiles?.[0];
      setDirty(false);
      setSelectedId(fallback?.id ?? null);
      setDraft(fallback ? draftFrom(fallback) : null);
      setStatus(null);
      return;
    }
    if (!saved || !confirm(`Delete “${saved.name}”? Events using it will fall back to the default ICP.`)) return;
    try {
      await deleteIcpProfile(workspaceId, saved.id);
      toast.success("ICP deleted");
      setDirty(false);
      setSelectedId(null);
      await mutate();
    } catch (err: any) {
      toast.error(err?.message || "Could not delete ICP");
    }
  };

  const listItems: (IcpProfile | IcpProfileDraft)[] = [
    ...(profiles ?? []),
    ...(selectedId === NEW_ID && draft ? [draft] : []),
  ];

  if (!workspaceId) {
    return (
      <SettingsLayout activeSection="/settings/icp">
        <p className="p-6 text-gray-500">Loading workspace…</p>
      </SettingsLayout>
    );
  }

  const isNew = selectedId === NEW_ID;
  const isDefault = Boolean(saved?.is_default) && !isNew;

  return (
    <SettingsLayout activeSection="/settings/icp">
      <div className="mx-auto w-full max-w-7xl space-y-5 p-6 pb-24 sm:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
              Ideal customer profiles
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-gray-600">
              Define who you want to reach. Use your ICPs across events, Discover and lead
              qualification.
            </p>
          </div>
          {isAdmin && draft && (
            <Button type="button" className="shrink-0" onClick={() => startNew()}>
              <Plus className="h-4 w-4" /> Create ICP
            </Button>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-xl bg-primary/5 px-4 py-3 text-sm text-gray-700">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>
            Start with your ideal companies and people. Competitors and advanced filters can be
            added anytime. The default ICP is used by Discover, lead scoring and every event that
            doesn&apos;t pick a specific profile.
          </span>
        </div>

        {!isAdmin && (
          <p className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Only workspace admins can edit ICPs. You can view the current profiles below.
          </p>
        )}

        {loadError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-100 bg-red-50 px-4 py-4 text-sm text-red-800">
            <span>Couldn&apos;t load ICPs: {loadError.message || "request failed"}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => mutate()}>
              Retry
            </Button>
          </div>
        ) : isLoading || !draft ? (
          <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-8 text-gray-500">
            <Loader2 className="h-5 w-5 animate-spin" />
            Loading ICPs…
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
            {/* Profile list */}
            <aside className="rounded-xl border border-gray-200 bg-white p-4 lg:sticky lg:top-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-gray-900">Your ICPs</h2>
                <span className="text-xs text-gray-500">
                  {profiles?.length ?? 0} profile{profiles?.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {listItems.map((p) => {
                  const id = p.id ?? NEW_ID;
                  const active = id === selectedId;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => p.id && select(p as IcpProfile)}
                      className={cn(
                        "w-full rounded-lg border px-3 py-3 text-left transition-colors",
                        active
                          ? "border-primary/40 bg-primary/5"
                          : "border-gray-200 bg-white hover:bg-gray-50",
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        {p.is_default && (
                          <Badge variant="default" className="bg-emerald-100 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100">
                            Default
                          </Badge>
                        )}
                        {!p.id && (
                          <Badge variant="secondary" className="text-[10px]">
                            Unsaved
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 truncate text-sm font-semibold text-gray-900">
                        {(active ? draft.name : p.name) || "Untitled ICP"}
                      </p>
                      <p className="truncate text-xs text-gray-500">
                        {[...(p.industries || []), ...(p.company_types || [])]
                          .slice(0, 2)
                          .join(", ") || "No industry selected"}
                      </p>
                      <p className="truncate text-xs text-gray-500">
                        {icpLocations(p) || "Any location"}
                      </p>
                    </button>
                  );
                })}
              </div>
              {isAdmin && (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 w-full"
                  onClick={() => startNew()}
                >
                  <Plus className="h-4 w-4" /> New ICP
                </Button>
              )}
              <div className="mt-4 rounded-lg bg-gray-50 p-3 text-xs leading-relaxed text-gray-600">
                <strong className="text-gray-800">How profiles work</strong>
                <br />
                Pick a saved ICP on an event. Event-specific notes don&apos;t change this
                account-level profile.
              </div>
            </aside>

            {/* Editor */}
            <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 truncate text-lg font-semibold text-gray-900">
                    {draft.name || "Untitled ICP"}
                    {isDefault && (
                      <Badge variant="default" className="bg-emerald-100 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100">
                        Default
                      </Badge>
                    )}
                  </h2>
                  <p className="mt-0.5 text-xs text-gray-500">
                    Workspace ICP ·{" "}
                    {draft.updated_at
                      ? `Last saved ${new Date(draft.updated_at).toLocaleDateString()}`
                      : "New profile"}
                  </p>
                </div>
                {isAdmin && !isNew && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => startNew(draft)}>
                      <Copy className="h-4 w-4" /> Duplicate
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={makeDefault}
                      disabled={isDefault}
                    >
                      <Star className="h-4 w-4" /> {isDefault ? "Default ICP" : "Set as default"}
                    </Button>
                  </div>
                )}
              </div>

              <div className="mt-4 px-6">
                <ProfileSummary draft={draft} />
              </div>

              <nav
                className="mt-4 flex gap-1 overflow-x-auto border-y border-gray-100 bg-gray-50/60 px-4"
                role="tablist"
              >
                {ICP_TABS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={t === tab}
                    onClick={() => setTab(t)}
                    className={cn(
                      "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors",
                      t === tab
                        ? "border-primary font-semibold text-primary"
                        : "border-transparent text-gray-500 hover:text-gray-800",
                    )}
                  >
                    {t}
                  </button>
                ))}
              </nav>

              <div className="min-h-[460px] p-6">
                <IcpProfileEditor
                  draft={draft}
                  onChange={patch}
                  tab={tab}
                  canEdit={isAdmin}
                  workspaceId={workspaceId}
                />
              </div>

              {isAdmin && (
                <div className="flex flex-col gap-3 border-t border-gray-200 bg-white px-6 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={remove}
                      disabled={!isNew && (profiles?.length ?? 0) < 2}
                      className="text-red-600 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" /> {isNew ? "Discard" : "Delete profile"}
                    </Button>
                  </div>
                  <div className="flex items-center gap-3">
                    {status && (
                      <span
                        role={status.error ? "alert" : "status"}
                        className={cn("text-xs", status.error ? "text-red-600" : "text-gray-500")}
                      >
                        {status.text}
                      </span>
                    )}
                    <Button type="button" onClick={save} disabled={saving || !dirty}>
                      {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                      Save changes
                    </Button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </SettingsLayout>
  );
}
