import { useMemo, useState } from "react";
import useSWR, { mutate } from "swr";
import toast from "react-hot-toast";
import { Check, Loader2, Plus, Sparkles } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useIcpProfiles } from "@/components/events/icp-profile-select";
import {
  ICP_TABS,
  IcpProfileEditor,
  ProfileSummary,
  type IcpTab,
} from "@/components/settings/icp/icp-profile-editor";
import {
  createIcpProfile,
  emptyIcpProfile,
  icpLocations,
  icpSizeLabel,
  validateIcpProfile,
  type IcpProfile,
  type IcpProfileDraft,
} from "@/lib/icpProfiles";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";

const STOP_WORDS = new Set(["and", "the", "for", "with", "event", "events", "summit", "conference", "day", "expo", "meetup"]);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9+]+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w)),
  );
}

/**
 * The saved ICP whose industries, roles and keywords best overlap the event's
 * name and description. Falls back to the workspace default.
 */
export function suggestIcpProfile(profiles: IcpProfile[], eventText: string) {
  const eventWords = words(eventText);
  let best: { profile: IcpProfile; matched: string[] } | null = null;
  if (eventWords.size) {
    for (const p of profiles) {
      const terms = [
        p.name,
        ...p.industries,
        ...p.company_types,
        ...p.keywords,
        ...p.functions,
        ...p.job_titles,
        ...p.technologies,
      ];
      const matched = terms.filter((t) => [...words(t)].some((w) => eventWords.has(w)));
      if (matched.length && (!best || matched.length > best.matched.length)) {
        best = { profile: p, matched };
      }
    }
  }
  if (best) return { id: best.profile.id, reason: `Matches ${best.matched.slice(0, 2).join(", ")}` };
  const fallback = profiles.find((p) => p.is_default);
  return fallback ? { id: fallback.id, reason: "Your workspace default" } : null;
}

function ProfileCard({
  profile,
  selected,
  suggestion,
  onSelect,
}: {
  profile: IcpProfile;
  selected: boolean;
  suggestion: string | null;
  onSelect: () => void;
}) {
  const companyFit = [...profile.industries, ...profile.company_types].join(", ");
  const people = [...profile.job_titles, ...profile.seniority].join(", ");
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "relative flex w-full flex-col gap-1.5 rounded-xl border bg-white p-4 text-left transition-colors",
        selected
          ? "border-primary ring-2 ring-primary/15"
          : "border-gray-200 hover:border-gray-300",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-gray-900">{profile.name}</span>
          {profile.is_default && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
              Default
            </span>
          )}
        </div>
        <span
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
            selected ? "border-primary bg-primary text-white" : "border-gray-300",
          )}
        >
          {selected && <Check className="h-3 w-3" />}
        </span>
      </div>
      {suggestion && (
        <span className="flex items-center gap-1 text-[11px] font-medium text-primary">
          <Sparkles className="h-3 w-3" /> Suggested · {suggestion}
        </span>
      )}
      <p className="truncate text-xs text-gray-600" title={companyFit}>
        {companyFit || "Any industry"} · {icpSizeLabel(profile)}
      </p>
      <p className="truncate text-xs text-gray-500" title={people}>
        {people || "Any role"} · {icpLocations(profile) || "Any location"}
      </p>
    </button>
  );
}

function CreateIcpDialog({
  open,
  onOpenChange,
  workspaceId,
  initialDescription,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  initialDescription: string;
  onCreated: (profile: IcpProfile) => void;
}) {
  // Remounted (new key) on every open, so each starts from a clean draft.
  const [draft, setDraft] = useState<IcpProfileDraft>(() => ({
    ...emptyIcpProfile(),
    description: initialDescription,
  }));
  const [tab, setTab] = useState<IcpTab>("Overview");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    const problem = validateIcpProfile(draft);
    if (problem) {
      setError(problem);
      setTab("Overview");
      return;
    }
    setSaving(true);
    try {
      const created: IcpProfile = await createIcpProfile(workspaceId, draft);
      await mutate(["icp-profiles", workspaceId]);
      toast.success(`"${created.name}" saved to your ICPs`);
      onCreated(created);
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || "Couldn't save this ICP.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>New ICP</DialogTitle>
          <DialogDescription>
            Saved to Settings → Ideal customer profiles, so you can reuse it on other events.
          </DialogDescription>
        </DialogHeader>

        <ProfileSummary draft={draft} />

        <nav className="flex gap-1 overflow-x-auto border-b border-gray-100" role="tablist">
          {ICP_TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === tab}
              onClick={() => setTab(t)}
              className={cn(
                "whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
                t === tab
                  ? "border-primary font-semibold text-primary"
                  : "border-transparent text-gray-500 hover:text-gray-800",
              )}
            >
              {t}
            </button>
          ))}
        </nav>

        <div className="min-h-[320px]">
          <IcpProfileEditor
            draft={draft}
            onChange={(patch) => {
              setError("");
              setDraft((prev) => ({ ...prev, ...patch }));
            }}
            tab={tab}
            canEdit
            workspaceId={workspaceId}
          />
        </div>

        <DialogFooter className="items-center gap-2">
          <div className="flex items-center gap-2">
            {error && (
              <span role="alert" className="text-xs text-red-600">
                {error}
              </span>
            )}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save ICP
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Pick which saved ICP an event targets. `value` null means the workspace
 * default, so the event follows it if the default changes later.
 */
export function EventIcpPicker({
  workspaceId,
  value,
  onChange,
  eventText,
  notes,
}: {
  workspaceId: string;
  value: string | null;
  onChange: (next: string | null) => void;
  /** Event name and description, used to suggest a profile. */
  eventText: string;
  /** Event-specific notes, offered as the description of a new ICP. */
  notes: string;
}) {
  const { data: profiles = [], isLoading } = useIcpProfiles(workspaceId);
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const isAdmin = userData?.permissions?.is_workspace_admin === true;
  const [creating, setCreating] = useState(false);
  const [createFrom, setCreateFrom] = useState("");
  const [createKey, setCreateKey] = useState(0);

  const suggestion = useMemo(() => suggestIcpProfile(profiles, eventText), [profiles, eventText]);
  const defaultProfile = profiles.find((p) => p.is_default);
  const selectedId = value || defaultProfile?.id || null;

  // Suggested first, then default, then the rest in their saved order.
  const ordered = useMemo(
    () =>
      [...profiles].sort(
        (a, b) =>
          Number(b.id === suggestion?.id) - Number(a.id === suggestion?.id) ||
          Number(b.is_default) - Number(a.is_default),
      ),
    [profiles, suggestion],
  );

  const openCreate = (description: string) => {
    setCreateFrom(description);
    setCreateKey((k) => k + 1);
    setCreating(true);
  };

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-4 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading your ICPs…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {ordered.map((p) => (
          <ProfileCard
            key={p.id}
            profile={p}
            selected={p.id === selectedId}
            suggestion={p.id === suggestion?.id && profiles.length > 1 ? suggestion.reason : null}
            // Choosing the default stores null, so the event keeps following the workspace default.
            onSelect={() => onChange(p.is_default ? null : p.id)}
          />
        ))}
        {isAdmin && (
          <button
            type="button"
            onClick={() => openCreate("")}
            className="flex min-h-[104px] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-gray-300 bg-gray-50/60 p-4 text-sm font-medium text-gray-700 transition-colors hover:border-primary hover:text-primary"
          >
            <Plus className="h-4 w-4" />
            Create new ICP
            <span className="text-xs font-normal text-gray-500">Also saved in Settings</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
        <span>
          {isAdmin
            ? "Edit or add profiles anytime in "
            : "Only workspace admins can add ICPs. Manage them in "}
          <a
            href={workspacePath(workspaceId, "/settings/icp")}
            className="font-medium text-primary hover:underline"
            target="_blank"
            rel="noopener noreferrer"
          >
            Ideal customer profiles
          </a>
          .
        </span>
        {isAdmin && notes.trim() && (
          <button
            type="button"
            onClick={() => openCreate(notes.trim())}
            className="font-medium text-primary hover:underline"
          >
            Save these notes as a new ICP
          </button>
        )}
      </div>

      {isAdmin && (
        <CreateIcpDialog
          key={createKey}
          open={creating}
          onOpenChange={setCreating}
          workspaceId={workspaceId}
          initialDescription={createFrom}
          onCreated={(created) => onChange(created.id)}
        />
      )}
    </div>
  );
}
