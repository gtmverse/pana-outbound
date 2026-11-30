import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Building2,
  ChevronRight,
  Copy,
  ScanLine,
  Search,
  Trophy,
  ExternalLink,
  Mail,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SectionLoader } from "@/components/ui/loader";
import { EventTabEmptyState } from "@/components/events/event-tab-ui";
import { tierStyle } from "@/components/events/hosting/tier-style";
import EventBoothPackages from "@/components/events/hosting/event-booth-packages";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import { cn } from "@/lib/utils";
import {
  LEAD_STATUS_LABELS,
  RATING_LABELS,
  TIER_OPTIONS,
  createExhibitor,
  deleteExhibitor,
  inviteExhibitorMember,
  listExhibitorLeads,
  listExhibitorTeam,
  listExhibitors,
  removeExhibitorMember,
  resendExhibitorInvite,
  tierLabel,
  tierTone,
  updateExhibitor,
  updateExhibitorMemberRole,
  type Exhibitor,
  type ExhibitorInput,
  type ExhibitorTier,
} from "@/lib/eventExhibitors";

function TierPill({ tier }: { tier: string }) {
  return (
    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", tierTone(tier))}>
      {tierLabel(tier)}
    </span>
  );
}

function errorMessage(err: unknown, fallback: string) {
  return err instanceof Error ? err.message : fallback;
}

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  progress,
  small,
}: {
  icon: typeof Users;
  label: string;
  value: React.ReactNode;
  hint?: string;
  progress?: number;
  small?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-gray-200/90 bg-white p-4 dark:border-border dark:bg-card">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</span>
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-50 text-gray-400 dark:bg-muted">
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
      </div>
      <span
        className={cn(
          "mt-2 truncate font-semibold leading-none tracking-tight tabular-nums text-gray-900 dark:text-gray-100",
          small ? "text-base leading-tight" : "text-[22px]",
        )}
      >
        {value}
      </span>
      {hint ? <span className="mt-2 text-[11px] text-gray-400">{hint}</span> : null}
      {progress != null ? (
        <span className="mt-auto block pt-3">
          <span className="block h-1 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
            <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, progress)}%` }} />
          </span>
        </span>
      ) : null}
    </div>
  );
}

function ExhibitorCard({
  x,
  canEdit,
  onOpen,
  onEdit,
  onDelete,
}: {
  x: Exhibitor;
  canEdit: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const style = tierStyle(x.tier);
  const staff = x.team_count + x.invited_count;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen();
      }}
      className="group relative cursor-pointer overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)] transition-all hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:border-border dark:bg-card"
    >
      {/* Tier band */}
      <div className={cn("relative flex h-14 items-start justify-between bg-gradient-to-r px-4 pt-3", style.band, style.ink)}>
        <span className="text-[10px] font-black uppercase tracking-[0.22em] opacity-90">{tierLabel(x.tier)}</span>
        {x.booth_number ? (
          <span className="rounded-md bg-black/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur-sm">
            Booth {x.booth_number}
          </span>
        ) : null}
        <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,transparent_40%,rgba(255,255,255,.35)_50%,transparent_60%)] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </div>

      <div className="px-4 pb-4">
        <div className="-mt-6 flex items-end justify-between gap-2">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-white bg-white shadow-md dark:border-card">
            {x.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={x.logo_url} alt="" className="h-full w-full object-contain p-1" />
            ) : (
              <span className="text-sm font-black text-gray-600">{x.company_name.slice(0, 2).toUpperCase()}</span>
            )}
          </div>
          {canEdit ? (
            <div onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${x.company_name}`}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={onEdit}>
                    <Pencil className="mr-2 h-4 w-4" /> Edit details
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void copyTextToClipboard(x.portal_url, "Portal link copied")}>
                    <Copy className="mr-2 h-4 w-4" /> Copy portal link
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={onDelete}>
                    <Trash2 className="mr-2 h-4 w-4" /> Remove
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : null}
        </div>

        <p className="mt-3 truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{x.company_name}</p>
        <p className="mt-0.5 line-clamp-1 text-xs text-gray-500">{x.description || x.website || x.contact_email || "No description yet"}</p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-gray-50 px-3 py-2.5 dark:bg-muted/40">
            <p className="text-lg font-semibold leading-none tabular-nums text-gray-900 dark:text-gray-100">{x.lead_count}</p>
            <p className="mt-1 text-[10.5px] text-gray-500">Leads captured</p>
          </div>
          <div className="rounded-xl bg-gray-50 px-3 py-2.5 dark:bg-muted/40">
            <p className="text-lg font-semibold leading-none tabular-nums text-gray-900 dark:text-gray-100">
              {x.team_count}
              <span className="text-xs font-medium text-gray-400"> / {staff}</span>
            </p>
            <p className="mt-1 text-[10.5px] text-gray-500">Staff joined</p>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px]">
          <span className={cn("inline-flex items-center gap-1.5 font-medium", x.lead_capture_enabled ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
            <span className={cn("h-1.5 w-1.5 rounded-full", x.lead_capture_enabled ? "bg-emerald-500" : "bg-amber-500")} aria-hidden />
            {x.lead_capture_enabled ? "Lead capture on" : "Lead capture off"}
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-gray-400 transition-colors group-hover:text-gray-900 dark:group-hover:text-gray-100">
            Manage <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </span>
        </div>
      </div>
    </div>
  );
}

export default function EventExhibitors({
  event,
  workspaceId,
  canEdit,
}: {
  event: { id: string; name?: string };
  workspaceId: string;
  canEdit: boolean;
}) {
  const listSWR = useSWR(["event-exhibitors", event.id], () => listExhibitors(workspaceId, event.id));
  const [editing, setEditing] = useState<Exhibitor | "new" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Exhibitor | null>(null);
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [query, setQuery] = useState("");

  const rows = listSWR.data ?? [];
  const open = rows.find((r) => r.id === openId) ?? null;
  const totals = rows.reduce(
    (acc, r) => ({
      leads: acc.leads + r.lead_count,
      team: acc.team + r.team_count,
      invited: acc.invited + r.invited_count,
    }),
    { leads: 0, team: 0, invited: 0 },
  );
  const tierCounts = rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.tier]: (acc[r.tier] ?? 0) + 1 }), {});
  const sponsors = rows.filter((r) => r.tier !== "exhibitor").length;
  const topBooth = [...rows].sort((a, b) => b.lead_count - a.lead_count)[0];
  const staffTotal = totals.team + totals.invited;
  const q = query.trim().toLowerCase();
  const visible = rows
    .filter((r) => tierFilter === "all" || r.tier === tierFilter)
    .filter((r) => !q || r.company_name.toLowerCase().includes(q) || r.booth_number.toLowerCase().includes(q))
    .sort((a, b) => tierStyle(a.tier).rank - tierStyle(b.tier).rank || a.company_name.localeCompare(b.company_name));

  return (
    <div className="space-y-6">
      {/* ── Summary ─────────────────────────────────────────────────── */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)]">
        <div className="relative overflow-hidden rounded-2xl border border-gray-200/90 bg-white p-5 dark:border-border dark:bg-card">
          <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-indigo-400/10 blur-2xl" aria-hidden />
          <div className="relative flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Exhibitors &amp; sponsors</p>
              <p className="mt-1.5 text-[34px] font-semibold leading-none tracking-tight tabular-nums text-gray-900 dark:text-gray-100">
                {listSWR.data ? rows.length : "—"}
              </p>
              <p className="mt-2 text-[11px] text-gray-400">
                {sponsors} {sponsors === 1 ? "sponsor" : "sponsors"} · {rows.length - sponsors} exhibiting
              </p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900">
              <Building2 className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <div className="relative mt-5">
            <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
              {TIER_OPTIONS.filter((t) => tierCounts[t.value]).map((t) => (
                <span
                  key={t.value}
                  className={cn("h-full first:rounded-l-full last:rounded-r-full", tierStyle(t.value).swatch)}
                  style={{ width: `${(tierCounts[t.value] / rows.length) * 100}%` }}
                />
              ))}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-1">
              {rows.length ? (
                TIER_OPTIONS.filter((t) => tierCounts[t.value]).map((t) => (
                  <span key={t.value} className="inline-flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                    <span className={cn("h-2 w-2 rounded-full", tierStyle(t.value).swatch)} aria-hidden />
                    {t.label}
                    <span className="font-semibold tabular-nums text-gray-800 dark:text-gray-200">{tierCounts[t.value]}</span>
                  </span>
                ))
              ) : (
                <span className="text-[11px] text-gray-400">Tier mix shows here as you add companies.</span>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <StatTile
            icon={Users}
            label="Booth staff joined"
            value={totals.team}
            hint={totals.invited ? `${totals.invited} invited, not joined yet` : "Everyone invited has joined"}
            progress={staffTotal ? (totals.team / staffTotal) * 100 : undefined}
          />
          <StatTile icon={Target} label="Leads captured" value={totals.leads} hint="Across all booths" />
          <StatTile
            icon={Trophy}
            label="Top booth"
            value={topBooth && topBooth.lead_count ? topBooth.company_name : "—"}
            hint={topBooth && topBooth.lead_count ? `${topBooth.lead_count} leads` : "Most leads captured"}
            small
          />
        </div>
      </div>

      {/* ── Exhibitors ──────────────────────────────────────────────── */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Exhibitors</h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Each booth team signs in to its own exhibitor portal and scans attendee badges there for leads.
            </p>
          </div>
          {canEdit ? (
            <Button size="sm" className="h-9 gap-1.5 text-xs" onClick={() => setEditing("new")}>
              <Plus className="h-3.5 w-3.5" /> Add exhibitor
            </Button>
          ) : null}
        </div>

        {rows.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search company or booth"
                aria-label="Search exhibitors"
                className="h-9 w-full rounded-lg border border-gray-200 bg-white pl-9 pr-3 text-xs outline-none transition placeholder:text-gray-400 focus:border-gray-300 focus:ring-4 focus:ring-gray-100 dark:border-border dark:bg-card dark:focus:ring-muted"
              />
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by tier">
              {[{ value: "all", label: "All" }, ...TIER_OPTIONS.filter((t) => tierCounts[t.value])].map((t) => {
                const active = tierFilter === t.value;
                const count = t.value === "all" ? rows.length : tierCounts[t.value];
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTierFilter(t.value)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                      active
                        ? "border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900"
                        : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:text-gray-900 dark:border-border dark:bg-card dark:text-gray-300",
                    )}
                  >
                    {t.value !== "all" ? <span className={cn("h-2 w-2 rounded-full", tierStyle(t.value).swatch)} aria-hidden /> : null}
                    {t.label}
                    <span className={cn("tabular-nums", active ? "opacity-70" : "text-gray-400")}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {listSWR.isLoading ? (
          <SectionLoader />
        ) : rows.length === 0 ? (
          <div className="overflow-hidden rounded-2xl border border-gray-200/90 bg-white dark:border-border dark:bg-card">
            <div className="grid gap-0 md:grid-cols-3">
              {[
                { icon: Building2, title: "Add the companies", body: "Exhibitors and sponsors, with their tier and booth number." },
                { icon: UserPlus, title: "Invite booth staff", body: "Each team gets its own exhibitor portal to manage leads." },
                { icon: ScanLine, title: "Scan badges for leads", body: "Staff scan attendee badges from the exhibitor portal on their phones." },
              ].map((step, i) => (
                <div key={step.title} className="relative border-gray-100 p-6 md:border-r md:last:border-r-0 dark:border-border">
                  <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400">Step {i + 1}</span>
                  <span className="mt-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <step.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-gray-900 dark:text-gray-100">{step.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500">{step.body}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-gray-50/60 px-6 py-4 dark:border-border dark:bg-muted/20">
              <p className="text-xs text-gray-500">No exhibitors or sponsors yet. Add one yourself, or let companies book a booth package.</p>
              {canEdit ? (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 text-xs"
                    onClick={() => document.getElementById("booth-packages")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  >
                    Set up booth packages
                  </Button>
                  <Button size="sm" className="h-9 gap-1.5 text-xs" onClick={() => setEditing("new")}>
                    <Plus className="h-3.5 w-3.5" /> Add exhibitor
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        ) : visible.length === 0 ? (
          <EventTabEmptyState title="No exhibitors match" description="Try a different search or tier." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((x) => (
              <ExhibitorCard
                key={x.id}
                x={x}
                canEdit={canEdit}
                onOpen={() => setOpenId(x.id)}
                onEdit={() => setEditing(x)}
                onDelete={() => setConfirmDelete(x)}
              />
            ))}
          </div>
        )}
      </section>

      <div id="booth-packages" className="scroll-mt-6">
        <EventBoothPackages eventId={event.id} workspaceId={workspaceId} canEdit={canEdit} onBooked={() => void listSWR.mutate()} />
      </div>

      <ExhibitorFormDialog
        value={editing}
        onClose={() => setEditing(null)}
        onSave={async (data) => {
          if (editing === "new") {
            const created = await createExhibitor(workspaceId, event.id, data);
            toast.success("Exhibitor added. Now invite their booth staff.");
            await listSWR.mutate();
            setOpenId(created.id);
          } else if (editing) {
            await updateExhibitor(workspaceId, event.id, editing.id, data);
            toast.success("Exhibitor updated");
            await listSWR.mutate();
          }
        }}
      />

      <ExhibitorSheet
        exhibitor={open}
        workspaceId={workspaceId}
        eventId={event.id}
        canEdit={canEdit}
        onClose={() => setOpenId(null)}
        onChanged={() => void listSWR.mutate()}
      />

      <Dialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove {confirmDelete?.company_name}?</DialogTitle>
            <DialogDescription>
              Their booth staff lose access to the exhibitor portal, and the leads they captured are deleted. This
              can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>
              Keep
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!confirmDelete) return;
                try {
                  await deleteExhibitor(workspaceId, event.id, confirmDelete.id);
                  toast.success("Exhibitor removed");
                  setConfirmDelete(null);
                  await listSWR.mutate();
                } catch (err: unknown) {
                  toast.error(errorMessage(err, "Could not remove"));
                }
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const EMPTY: ExhibitorInput = {
  company_name: "",
  tier: "exhibitor",
  booth_number: "",
  description: "",
  logo_url: "",
  website: "",
  contact_email: "",
  lead_capture_enabled: true,
  internal_notes: "",
};

function ExhibitorFormDialog({
  value,
  onClose,
  onSave,
}: {
  value: Exhibitor | "new" | null;
  onClose: () => void;
  onSave: (data: ExhibitorInput) => Promise<void>;
}) {
  const [form, setForm] = useState<ExhibitorInput>(EMPTY);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (value === "new") setForm(EMPTY);
    else if (value) {
      const { company_name, tier, booth_number, description, logo_url, website, contact_email, lead_capture_enabled, internal_notes } =
        value;
      setForm({ company_name, tier, booth_number, description, logo_url, website, contact_email, lead_capture_enabled, internal_notes });
    }
  }, [value]);

  const set =
    (key: keyof ExhibitorInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.company_name?.trim()) {
      toast.error("Enter the company name");
      return;
    }
    setSaving(true);
    try {
      await onSave({ ...form, company_name: form.company_name.trim() });
      onClose();
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Could not save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={value !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{value === "new" ? "Add exhibitor or sponsor" : "Edit exhibitor"}</DialogTitle>
            <DialogDescription>Booth staff can update the description, logo and website from their portal.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ex-name">Company name</Label>
              <Input id="ex-name" value={form.company_name} onChange={set("company_name")} autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label>Tier</Label>
              <Select value={form.tier} onValueChange={(v) => setForm((f) => ({ ...f, tier: v as ExhibitorTier }))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIER_OPTIONS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ex-booth">Booth number</Label>
              <Input id="ex-booth" value={form.booth_number} onChange={set("booth_number")} placeholder="e.g. B12" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ex-web">Website</Label>
              <Input id="ex-web" type="url" value={form.website} onChange={set("website")} placeholder="https://" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ex-email">Contact email</Label>
              <Input id="ex-email" type="email" value={form.contact_email} onChange={set("contact_email")} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ex-logo">Logo URL</Label>
              <Input id="ex-logo" type="url" value={form.logo_url} onChange={set("logo_url")} placeholder="https://" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ex-notes">Internal notes</Label>
              <Textarea id="ex-notes" rows={2} value={form.internal_notes} onChange={set("internal_notes")} placeholder="Only your team sees this." />
            </div>
            <div className="flex items-center justify-between gap-4 sm:col-span-2">
              <div>
                <Label htmlFor="ex-capture">Lead capture</Label>
                <p className="text-xs text-gray-500">Booth staff can scan attendee badges and add leads.</p>
              </div>
              <Switch
                id="ex-capture"
                checked={Boolean(form.lead_capture_enabled)}
                onCheckedChange={(v) => setForm((f) => ({ ...f, lead_capture_enabled: v }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : value === "new" ? "Add exhibitor" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ExhibitorSheet({
  exhibitor,
  workspaceId,
  eventId,
  canEdit,
  onClose,
  onChanged,
}: {
  exhibitor: Exhibitor | null;
  workspaceId: string;
  eventId: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [tab, setTab] = useState<"team" | "leads">("team");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"admin" | "staff">("admin");
  const [busy, setBusy] = useState(false);

  const teamSWR = useSWR(exhibitor ? ["exhibitor-team", exhibitor.id] : null, () =>
    listExhibitorTeam(workspaceId, eventId, exhibitor!.id),
  );
  const leadsSWR = useSWR(exhibitor && tab === "leads" ? ["exhibitor-leads", exhibitor.id] : null, () =>
    listExhibitorLeads(workspaceId, eventId, exhibitor!.id),
  );

  useEffect(() => {
    setTab("team");
    setEmail("");
    setName("");
    // The first person invited usually runs the booth.
    setRole("admin");
  }, [exhibitor?.id]);

  const team = teamSWR.data ?? [];
  useEffect(() => {
    if (team.length) setRole("staff");
  }, [team.length]);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exhibitor || !email.trim()) return;
    setBusy(true);
    try {
      const member = await inviteExhibitorMember(workspaceId, eventId, exhibitor.id, {
        email: email.trim(),
        name: name.trim(),
        role,
      });
      toast.success(`Invitation sent to ${member.email}`);
      setEmail("");
      setName("");
      await teamSWR.mutate();
      onChanged();
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Could not send the invitation"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={Boolean(exhibitor)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {exhibitor ? (
          <div className="space-y-5 pb-6">
            <SheetHeader className="text-left">
              <div className="flex items-center gap-2">
                <SheetTitle>{exhibitor.company_name}</SheetTitle>
                <TierPill tier={exhibitor.tier} />
              </div>
              <SheetDescription>
                {exhibitor.booth_number ? `Booth ${exhibitor.booth_number} · ` : ""}
                {exhibitor.lead_count} leads · {exhibitor.team_count} staff
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => void copyTextToClipboard(exhibitor.portal_url, "Portal link copied")}
              >
                <Copy className="h-3.5 w-3.5" /> Copy portal link
              </Button>
              <Button variant="ghost" size="sm" className="gap-1.5 text-xs" asChild>
                <a href={exhibitor.portal_url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" /> Open portal
                </a>
              </Button>
            </div>

            <div className="flex gap-4 border-b border-gray-200">
              {(["team", "leads"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={cn(
                    "-mb-px border-b-2 pb-2 text-sm font-medium capitalize",
                    tab === t ? "border-primary text-gray-900" : "border-transparent text-gray-500 hover:text-gray-800",
                  )}
                >
                  {t === "team" ? "Booth team" : "Leads"}
                </button>
              ))}
            </div>

            {tab === "team" ? (
              <div className="space-y-4">
                {canEdit ? (
                  <form onSubmit={invite} className="space-y-2 rounded-lg border border-gray-200 p-3">
                    <p className="text-xs font-semibold text-gray-700">Invite booth staff</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
                      <Input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" />
                    </div>
                    <div className="flex items-center gap-2">
                      <Select value={role} onValueChange={(v) => setRole(v as "admin" | "staff")}>
                        <SelectTrigger className="h-9 w-[140px] text-xs" aria-label="Role">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="admin">Admin</SelectItem>
                          <SelectItem value="staff">Staff</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button type="submit" size="sm" className="gap-1.5 text-xs" disabled={busy || !email.trim()}>
                        <UserPlus className="h-3.5 w-3.5" /> Send invitation
                      </Button>
                    </div>
                    <p className="text-[11px] text-gray-500">
                      Admins can edit the booth profile and invite their own staff. Staff capture and manage leads.
                    </p>
                  </form>
                ) : null}

                {team.length === 0 ? (
                  <p className="py-6 text-center text-xs text-gray-500">No one on this booth team yet.</p>
                ) : (
                  <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                    {team.map((m) => (
                      <li key={m.id} className="flex items-center gap-3 px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-gray-900">{m.name || m.email}</p>
                          <p className="truncate text-xs text-gray-500">
                            {m.name ? `${m.email} · ` : ""}
                            {m.role === "admin" ? "Admin" : "Staff"}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
                            m.status === "active"
                              ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                              : "bg-amber-50 text-amber-700 ring-amber-200",
                          )}
                        >
                          {m.status === "active" ? "Joined" : "Invited"}
                        </span>
                        {canEdit ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Actions for ${m.email}`}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {m.status === "invited" ? (
                                <DropdownMenuItem
                                  onClick={async () => {
                                    try {
                                      const res = await resendExhibitorInvite(workspaceId, eventId, exhibitor.id, m.id);
                                      if (res.invite_url) await copyTextToClipboard(res.invite_url, "New invitation sent and link copied");
                                      await teamSWR.mutate();
                                    } catch (err: unknown) {
                                      toast.error(errorMessage(err, "Could not resend"));
                                    }
                                  }}
                                >
                                  <RefreshCw className="mr-2 h-4 w-4" /> Resend invitation
                                </DropdownMenuItem>
                              ) : null}
                              <DropdownMenuItem
                                onClick={async () => {
                                  try {
                                    await updateExhibitorMemberRole(
                                      workspaceId,
                                      eventId,
                                      exhibitor.id,
                                      m.id,
                                      m.role === "admin" ? "staff" : "admin",
                                    );
                                    await teamSWR.mutate();
                                  } catch (err: unknown) {
                                    toast.error(errorMessage(err, "Could not change the role"));
                                  }
                                }}
                              >
                                <Users className="mr-2 h-4 w-4" /> Make {m.role === "admin" ? "staff" : "admin"}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => (window.location.href = `mailto:${m.email}`)}>
                                <Mail className="mr-2 h-4 w-4" /> Email
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-red-600 focus:text-red-600"
                                onClick={async () => {
                                  try {
                                    await removeExhibitorMember(workspaceId, eventId, exhibitor.id, m.id);
                                    toast.success("Removed from the booth team");
                                    await teamSWR.mutate();
                                    onChanged();
                                  } catch (err: unknown) {
                                    toast.error(errorMessage(err, "Could not remove"));
                                  }
                                }}
                              >
                                <Trash2 className="mr-2 h-4 w-4" /> Remove from team
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {leadsSWR.isLoading ? (
                  <SectionLoader />
                ) : (leadsSWR.data ?? []).length === 0 ? (
                  <p className="py-6 text-center text-xs text-gray-500">This booth hasn&apos;t captured any leads yet.</p>
                ) : (
                  <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                    {(leadsSWR.data ?? []).map((lead) => (
                      <li key={lead.id} className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <p className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">{lead.display_name}</p>
                          {lead.rating ? (
                            <span className="text-[11px] font-semibold text-gray-600">{RATING_LABELS[lead.rating]}</span>
                          ) : null}
                          <span className="text-[11px] text-gray-500">{LEAD_STATUS_LABELS[lead.status]}</span>
                        </div>
                        <p className="truncate text-xs text-gray-500">
                          {[lead.job_title, lead.company, lead.email].filter(Boolean).join(" · ")}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
