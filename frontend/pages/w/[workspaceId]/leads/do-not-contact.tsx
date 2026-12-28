/**
 * Do not contact: everyone no segment may email.
 *
 *   Your list     Emails and company domains you uploaded (customers,
 *                 competitors, partners). Stops anyone already in a sequence.
 *   Unsubscribed  People who clicked unsubscribe or asked in a reply, with
 *                 the segment and email they unsubscribed from.
 *
 * Both are checked before Scout pays to unlock a person, at enrollment, and
 * again before every email.
 */
import { useEffect, useState, type ReactElement } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR, { useSWRConfig } from "swr";
import toast from "react-hot-toast";
import { ArrowLeft, Ban, Building2, MailX, Search, Trash2, Upload, User } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { ExcludeListDialog, exclusionsKey } from "@/components/outbound/exclude-list";
import { pageTitle } from "@/lib/brand";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { errorMessage, outbound, type ExclusionKind, type ExclusionSummary, type Unsubscribe } from "@/lib/outbound";

type Tab = "list" | "unsubscribed";

const VIA: Record<Unsubscribe["source"], string> = {
  link: "Unsubscribe link",
  reply: "Asked in a reply",
  manual: "Added by hand",
  bounce: "Bounced",
};

function day(iso?: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Stat({ label, value, hint, icon }: { label: string; value: number | undefined; hint: string; icon: ReactElement }) {
  return (
    <div className="rounded-[20px] border border-black/[0.06] bg-white px-4 py-3.5 dark:border-white/[0.08] dark:bg-card">
      <div className="flex items-center gap-2 text-gray-400">
        {icon}
        <p className="text-[11px] font-medium uppercase tracking-[0.06em]">{label}</p>
      </div>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-gray-950 dark:text-foreground">{(value ?? 0).toLocaleString()}</p>
      <p className="text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function Pager({ page, count, onPage }: { page: number; count: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(count / 25));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-gray-100 px-4 py-2.5 text-xs text-muted-foreground dark:border-border">
      <span>Page {page} of {pages}</span>
      <div className="flex gap-1.5">
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="h-7 rounded-full border border-gray-200 px-3 disabled:opacity-40 dark:border-border">Previous</button>
        <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className="h-7 rounded-full border border-gray-200 px-3 disabled:opacity-40 dark:border-border">Next</button>
      </div>
    </div>
  );
}

function YourList({ workspaceId, canEdit, onSummary, onUpload }: { workspaceId: string; canEdit: boolean; onSummary: (s: ExclusionSummary) => void; onUpload: () => void }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<ExclusionKind | "">("");
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const search = useDebounced(q);
  const key = ["outbound-exclusions", workspaceId, search, kind, page];
  const { data, error, isLoading, mutate } = useSWR(key, () => outbound.listExclusions(workspaceId, { q: search, kind, page }), {
    keepPreviousData: true,
  });
  const { mutate: globalMutate } = useSWRConfig();

  useEffect(() => setPage(1), [search, kind]);
  useEffect(() => setPicked([]), [search, kind, page]);
  useEffect(() => {
    if (data?.summary) onSummary(data.summary);
  }, [data?.summary, onSummary]);

  const rows = data?.results ?? [];
  const allPicked = rows.length > 0 && rows.every((r) => picked.includes(r.id));

  async function remove() {
    setRemoving(true);
    try {
      const res = await outbound.removeExclusions(workspaceId, picked);
      toast.success(`Removed ${res.removed.toLocaleString()} from the list`);
      setPicked([]);
      setConfirm(false);
      await mutate();
      void globalMutate(exclusionsKey(workspaceId));
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't remove them."));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-[20px] border border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3 dark:border-border">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search emails or domains"
            className="h-8 w-full rounded-full border border-gray-200 bg-white pl-8 pr-3 text-[13px] outline-none focus:border-gray-400 dark:border-border dark:bg-background" />
        </div>
        <div className="inline-flex rounded-full bg-gray-100 p-0.5 text-xs font-medium dark:bg-muted">
          {([["", "All"], ["email", "People"], ["domain", "Companies"]] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setKind(k)}
              className={cn("rounded-full px-3 py-1", kind === k ? "bg-white text-gray-950 shadow-sm dark:bg-card dark:text-foreground" : "text-gray-500")}>
              {label}
            </button>
          ))}
        </div>
        {canEdit && picked.length ? (
          <button type="button" onClick={() => setConfirm(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50">
            <Trash2 className="h-3.5 w-3.5" /> Remove {picked.length}
          </button>
        ) : null}
      </div>

      {isLoading && !data ? (
        <div className="py-12"><SectionLoader /></div>
      ) : error ? (
        <p className="px-4 py-8 text-sm text-red-600">{errorMessage(error, "Could not load the list.")}</p>
      ) : !rows.length ? (
        <div className="px-4 py-14 text-center">
          <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-400"><Ban className="h-5 w-5" /></span>
          <p className="mt-3 text-sm font-medium text-gray-950 dark:text-foreground">{search || kind ? "Nothing matches" : "Nobody on your list yet"}</p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted-foreground">
            {search || kind ? "Try another search." : "Upload your customers, competitors or partners, and no segment will ever email them."}
          </p>
          {canEdit && !search && !kind ? (
            <button type="button" onClick={onUpload}
              className="mt-4 inline-flex h-9 items-center gap-2 rounded-full bg-gray-950 px-4 text-sm font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
              <Upload className="h-4 w-4" /> Upload a list
            </button>
          ) : null}
        </div>
      ) : (
        <table className="w-full text-left text-[13px]">
          <thead className="text-[11px] uppercase tracking-[0.06em] text-gray-400">
            <tr className="border-b border-gray-100 dark:border-border">
              {canEdit ? (
                <th className="w-10 px-4 py-2">
                  <input type="checkbox" aria-label="Select all on this page" checked={allPicked}
                    onChange={() => setPicked(allPicked ? [] : rows.map((r) => r.id))} />
                </th>
              ) : null}
              <th className="px-4 py-2 font-medium">Email or domain</th>
              <th className="px-4 py-2 font-medium">Blocks</th>
              <th className="hidden px-4 py-2 font-medium sm:table-cell">From</th>
              <th className="px-4 py-2 text-right font-medium">Added</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60 dark:border-border/50 dark:hover:bg-background/40">
                {canEdit ? (
                  <td className="px-4 py-2.5">
                    <input type="checkbox" aria-label={`Select ${r.value}`} checked={picked.includes(r.id)}
                      onChange={() => setPicked((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id]))} />
                  </td>
                ) : null}
                <td className="px-4 py-2.5 font-mono text-[12.5px] text-gray-950 dark:text-foreground">{r.value}</td>
                <td className="px-4 py-2.5">
                  <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                    r.kind === "domain" ? "bg-violet-50 text-violet-700" : "bg-sky-50 text-sky-700")}>
                    {r.kind === "domain" ? <Building2 className="h-3 w-3" /> : <User className="h-3 w-3" />}
                    {r.kind === "domain" ? "Whole company" : "This person"}
                  </span>
                </td>
                <td className="hidden max-w-[220px] truncate px-4 py-2.5 text-muted-foreground sm:table-cell">{r.list_name || (r.source === "manual" ? "Added by hand" : "Pasted list")}</td>
                <td className="px-4 py-2.5 text-right text-muted-foreground">{day(r.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager page={page} count={data?.count ?? 0} onPage={setPage} />

      <DeleteDialog
        open={confirm}
        onOpenChange={setConfirm}
        onConfirm={remove}
        isLoading={removing}
        title={`Remove ${picked.length} from do not contact?`}
        description="New searches may find and email them again. Anyone already stopped stays stopped."
        confirmText="Remove"
      />
    </div>
  );
}

function Unsubscribed({ workspaceId, onSummary }: { workspaceId: string; onSummary: (s: ExclusionSummary) => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const search = useDebounced(q);
  const { data, error, isLoading } = useSWR(["outbound-unsubscribes", workspaceId, search, page],
    () => outbound.listUnsubscribes(workspaceId, { q: search, page }), { keepPreviousData: true });
  useEffect(() => setPage(1), [search]);
  useEffect(() => {
    if (data?.summary) onSummary(data.summary);
  }, [data?.summary, onSummary]);
  const rows = data?.results ?? [];

  return (
    <div className="overflow-hidden rounded-[20px] border border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-card">
      <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-3 dark:border-border">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by email"
            className="h-8 w-full rounded-full border border-gray-200 bg-white pl-8 pr-3 text-[13px] outline-none focus:border-gray-400 dark:border-border dark:bg-background" />
        </div>
        <p className="hidden text-[11px] text-muted-foreground sm:block">Unsubscribed people are never emailed again, by any segment.</p>
      </div>
      {isLoading && !data ? (
        <div className="py-12"><SectionLoader /></div>
      ) : error ? (
        <p className="px-4 py-8 text-sm text-red-600">{errorMessage(error, "Could not load unsubscribes.")}</p>
      ) : !rows.length ? (
        <div className="px-4 py-14 text-center">
          <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-400"><MailX className="h-5 w-5" /></span>
          <p className="mt-3 text-sm font-medium text-gray-950 dark:text-foreground">{search ? "Nothing matches" : "No unsubscribes"}</p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted-foreground">
            Every email has an unsubscribe link. When someone clicks it, or asks in a reply, they show up here.
          </p>
        </div>
      ) : (
        <table className="w-full text-left text-[13px]">
          <thead className="text-[11px] uppercase tracking-[0.06em] text-gray-400">
            <tr className="border-b border-gray-100 dark:border-border">
              <th className="px-4 py-2 font-medium">Person</th>
              <th className="hidden px-4 py-2 font-medium md:table-cell">Unsubscribed from</th>
              <th className="hidden px-4 py-2 font-medium sm:table-cell">How</th>
              <th className="px-4 py-2 text-right font-medium">When</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60 dark:border-border/50 dark:hover:bg-background/40">
                <td className="px-4 py-2.5">
                  {r.lead_id ? (
                    <Link href={workspacePath(workspaceId, `/leads/${r.lead_id}`)} className="font-medium text-gray-950 hover:underline dark:text-foreground">
                      {r.name || r.email}
                    </Link>
                  ) : (
                    <span className="font-medium text-gray-950 dark:text-foreground">{r.name || r.email}</span>
                  )}
                  <p className="text-[11px] text-muted-foreground">{[r.name ? r.email : "", r.company].filter(Boolean).join(" · ")}</p>
                </td>
                <td className="hidden px-4 py-2.5 md:table-cell">
                  {r.segment ? (
                    <>
                      <Link href={workspacePath(workspaceId, `/sequences/${r.segment.id}`)} className="text-gray-800 hover:underline dark:text-foreground">{r.segment.name}</Link>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {r.step_order ? `Email ${r.step_order}` : ""}{r.subject ? ` · ${r.subject}` : ""}
                      </p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">Not from a segment</span>
                  )}
                </td>
                <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">{VIA[r.source] ?? r.source}</td>
                <td className="px-4 py-2.5 text-right text-muted-foreground">{day(r.unsubscribed_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager page={page} count={data?.count ?? 0} onPage={setPage} />
    </div>
  );
}

export default function DoNotContactPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const access = useAccess();
  const canEdit = access.can("prospects", "create");
  const tab: Tab = router.query.tab === "unsubscribed" ? "unsubscribed" : "list";
  const [summary, setSummary] = useState<ExclusionSummary | null>(null);
  const [uploading, setUploading] = useState(false);
  const { mutate } = useSWRConfig();

  const setTab = (t: Tab) => void router.replace({ query: { ...router.query, tab: t } }, undefined, { shallow: true });

  if (!workspaceId) return null;
  return (
    <>
      <Head>
        <title>{pageTitle("Do not contact")}</title>
      </Head>
      <div className="min-h-full bg-[#f6f7f5] dark:bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          <Link href={workspacePath(workspaceId, "/leads")} className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Prospects
          </Link>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground sm:text-[28px]">Do not contact</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Nobody here is emailed by any segment. Scout skips them before paying to unlock, and the team checks again before every email.
              </p>
            </div>
            {canEdit ? (
              <button type="button" onClick={() => setUploading(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gray-950 px-4 text-sm font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
                <Upload className="h-4 w-4" /> Upload list
              </button>
            ) : null}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="People" value={summary?.emails} hint="Emails on your list" icon={<User className="h-3.5 w-3.5" />} />
            <Stat label="Companies" value={summary?.domains} hint="Every email at these domains" icon={<Building2 className="h-3.5 w-3.5" />} />
            <Stat label="Unsubscribed" value={summary?.unsubscribed} hint="Asked to stop" icon={<MailX className="h-3.5 w-3.5" />} />
            <Stat label="Prospects stopped" value={summary?.excluded_prospects} hint="Found or in a sequence, then blocked" icon={<Ban className="h-3.5 w-3.5" />} />
          </div>

          <div role="tablist" className="mt-6 flex gap-1 border-b border-gray-200 dark:border-border">
            {([["list", "Your list", (summary?.emails ?? 0) + (summary?.domains ?? 0)], ["unsubscribed", "Unsubscribed", summary?.unsubscribed ?? 0]] as const).map(([t, label, count]) => (
              <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)}
                className={cn("-mb-px border-b-2 px-3 pb-2.5 text-sm font-medium",
                  tab === t ? "border-gray-950 text-gray-950 dark:border-foreground dark:text-foreground" : "border-transparent text-gray-500 hover:text-gray-800")}>
                {label}
                <span className="ml-1.5 rounded-full bg-gray-100 px-1.5 py-0.5 text-[11px] tabular-nums text-gray-600 dark:bg-muted">{count.toLocaleString()}</span>
              </button>
            ))}
          </div>

          <div className="mt-4">
            {tab === "list" ? (
              <YourList workspaceId={workspaceId} canEdit={canEdit} onSummary={setSummary} onUpload={() => setUploading(true)} />
            ) : (
              <Unsubscribed workspaceId={workspaceId} onSummary={setSummary} />
            )}
          </div>
        </div>
      </div>
      <ExcludeListDialog
        workspaceId={workspaceId}
        open={uploading}
        onClose={() => setUploading(false)}
        onSaved={(res) => {
          setSummary(res.summary);
          void mutate((key) => Array.isArray(key) && (key[0] === "outbound-exclusions" || key[0] === "outbound-exclusions-summary"));
        }}
      />
    </>
  );
}

DoNotContactPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};
