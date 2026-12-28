/**
 * One website the team worked from: how its segments are doing, and ways to
 * start another one for it (same audience, new people, or read it again).
 */
import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import { ArrowLeft, ArrowRight, ExternalLink, Globe, Loader2, RefreshCw, Search, Users } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { AgentAvatar } from "@/components/outbound/agents";
import { StatePill, plural } from "@/components/outbound/sequence-ui";
import { pageTitle } from "@/lib/brand";
import { useAccess } from "@/lib/permissions";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { websiteHost } from "@/lib/segmentGroups";
import { MODE_LABEL, formatCredits, listResults, outbound, type Campaign } from "@/lib/outbound";

function SiteLogo({ host, src }: { host: string; src?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#e8f3dc] text-xl font-bold uppercase text-[#2f6b1f]">
        {host.charAt(0) || <Globe className="h-6 w-6" />}
      </span>
    );
  }
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_8px_20px_-12px_rgba(15,26,18,0.35)] dark:bg-white/10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" referrerPolicy="no-referrer" className="h-9 w-9 object-contain" onError={() => setFailed(true)} />
    </span>
  );
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-black/[0.06] bg-white px-4 py-3 dark:border-white/[0.08] dark:bg-card">
      <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-gray-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-gray-950 dark:text-foreground">{value}</p>
      {hint ? <p className="text-[11px] text-gray-500">{hint}</p> : null}
    </div>
  );
}

function Option({
  icon,
  title,
  body,
  cost,
  children,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  cost: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-[20px] border border-black/[0.06] bg-white p-5 dark:border-white/[0.08] dark:bg-card">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-700 dark:bg-muted dark:text-foreground">{icon}</span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-950 dark:text-foreground">{title}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{body}</p>
        </div>
      </div>
      <div className="mt-4 flex-1">{children}</div>
      <p className="mt-3 text-[11px] text-gray-400">{cost}</p>
    </div>
  );
}

function SitePage() {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const host = typeof router.query.host === "string" ? router.query.host.toLowerCase() : "";
  const access = useAccess();
  const canCreate = access.can("segments", "create");
  const canReadSite = access.can("agent", "edit");
  const [describe, setDescribe] = useState("");
  const [going, setGoing] = useState<string | null>(null);

  const { data, isLoading } = useSWR(workspaceId ? ["outbound-campaigns", workspaceId] : null, () => outbound.listCampaigns(workspaceId as string));
  const { data: iconData } = useSWR(workspaceId ? ["outbound-site-icons", workspaceId, "page"] : null, () => outbound.siteIcons(workspaceId as string), {
    revalidateOnFocus: false,
  });

  const segments = useMemo(
    () => listResults<Campaign>(data).filter((c) => websiteHost(c.source_website) === host && c.status !== "stopped"),
    [data, host],
  );
  // The audiences this site's segments were built on, newest first, once each.
  const audiences = useMemo(() => {
    const seen = new Map<string, Campaign>();
    for (const c of [...segments].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))) {
      if (!seen.has(c.icp)) seen.set(c.icp, c);
    }
    return [...seen.values()];
  }, [segments]);

  if (!workspaceId || isLoading) return <div className="py-24"><SectionLoader /></div>;

  const ws = workspaceId;
  const sum = (k: "sourced" | "sent" | "replied" | "meetings") => segments.reduce((n, c) => n + (c.stats?.[k] ?? 0), 0);
  const live = segments.filter((c) => c.status === "active").length;
  const sent = sum("sent");
  const replied = sum("replied");
  const credits = segments.reduce((n, c) => n + (Number(c.stats?.credits_spent) || 0), 0);
  const go = (key: string, href: string) => {
    setGoing(key);
    void router.push(href);
  };

  return (
    <>
      <Head>
        <title>{pageTitle(host)}</title>
      </Head>
      <div className="min-h-full bg-[#f6f7f5] dark:bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          <Link href={workspacePath(ws, "/autopilot")} className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Segments
          </Link>

          <div className="mt-4 flex flex-wrap items-center gap-4">
            <SiteLogo host={host} src={iconData?.icons?.[host]} />
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground sm:text-[28px]">{host}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                <span>{plural(segments.length, "segment")}{live ? ` · ${live} live` : ""}</span>
                <a href={`https://${host}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-gray-900 hover:underline">
                  Visit site <ExternalLink className="h-3 w-3" />
                </a>
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="People found" value={sum("sourced").toLocaleString()} />
            <Stat label="Emails sent" value={sent.toLocaleString()} />
            <Stat label="Replies" value={replied.toLocaleString()} hint={sent ? `${Math.round((replied / sent) * 1000) / 10}% reply rate` : undefined} />
            <Stat label="Meetings" value={sum("meetings").toLocaleString()} />
            <Stat label="Credits spent" value={formatCredits(credits)} />
          </div>

          {/* Start another */}
          {canCreate ? (
            <section id="new" className="mt-8 scroll-mt-6">
              <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Start a new segment for {host}</h2>
              <p className="mt-0.5 text-xs text-gray-500">Pick up from what the team already knows about it, or read it again.</p>
              <div className="mt-3 grid gap-3 lg:grid-cols-3">
                <Option
                  icon={<Users className="h-4 w-4" />}
                  title="Same audience, more people"
                  body="Start from one of this site's audiences. Scout finds people the earlier segments haven't reached."
                  cost="Free to set up. Credits only once it runs."
                >
                  {audiences.length ? (
                    <div className="space-y-1.5">
                      {audiences.slice(0, 5).map((c) => (
                        <button
                          key={c.icp}
                          type="button"
                          disabled={!!going}
                          onClick={() => go(`icp:${c.icp}`, workspacePath(ws, `/autopilot/setup?icp=${c.icp}`))}
                          className="flex w-full items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 text-left text-[13px] text-gray-900 hover:bg-gray-100 disabled:opacity-60 dark:bg-background/40 dark:text-foreground dark:hover:bg-muted"
                        >
                          <span className="min-w-0 flex-1 truncate">{c.name}</span>
                          {going === `icp:${c.icp}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowRight className="h-3.5 w-3.5 text-gray-400" />}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500">No audiences from this site yet.</p>
                  )}
                </Option>

                <Option
                  icon={<Search className="h-4 w-4" />}
                  title="Describe new people"
                  body="Say who else to go after for this company, in plain words. Atlas turns it into a search."
                  cost="Free to search. Credits only once it runs."
                >
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (describe.trim()) go("describe", workspacePath(ws, `/autopilot/setup?q=${encodeURIComponent(describe.trim())}`));
                    }}
                  >
                    <textarea
                      value={describe}
                      onChange={(e) => setDescribe(e.target.value)}
                      rows={3}
                      placeholder="e.g. Heads of marketing at UK restaurant chains"
                      className="w-full resize-none rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-gray-400 dark:border-border dark:bg-background"
                    />
                    <button
                      type="submit"
                      disabled={!describe.trim() || !!going}
                      className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-950 px-3 text-xs font-medium text-white disabled:opacity-40 dark:bg-foreground dark:text-background"
                    >
                      {going === "describe" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />} Find them
                    </button>
                  </form>
                </Option>

                <Option
                  icon={<RefreshCw className="h-4 w-4" />}
                  title="Read the website again"
                  body="Atlas reads the site from scratch and suggests fresh audiences. This also updates your company profile."
                  cost="Uses 5 credits."
                >
                  {canReadSite ? (
                    <button
                      type="button"
                      disabled={!!going}
                      onClick={() => go("read", workspacePath(ws, `/autopilot/setup?site=${encodeURIComponent(host)}`))}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60 dark:border-border dark:bg-background dark:text-foreground"
                    >
                      {going === "read" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AgentAvatar id="atlas" size="xs" />} Read {host}
                    </button>
                  ) : (
                    <p className="text-xs text-gray-500">Only an admin can read a website, because it changes the company profile.</p>
                  )}
                </Option>
              </div>
            </section>
          ) : null}

          {/* Its segments */}
          <section className="mt-8">
            <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Segments from {host}</h2>
            <div className="mt-3 overflow-hidden rounded-[20px] border border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-card">
              {segments.length ? (
                <ul className="divide-y divide-gray-100 dark:divide-border">
                  {segments.map((c) => {
                    const s = c.stats;
                    return (
                      <li key={c.id}>
                        <Link
                          href={workspacePath(ws, `/autopilot/${c.id}`)}
                          className="group flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 hover:bg-[#f9faf7] dark:hover:bg-white/[0.03]"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-gray-950 group-hover:text-[#3f6d12] dark:text-foreground">{c.name}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                              <StatePill c={c} />
                              <span>{MODE_LABEL[c.mode]}</span>
                            </div>
                          </div>
                          {([
                            ["Found", s?.sourced ?? 0],
                            ["Sent", s?.sent ?? 0],
                            ["Replies", s?.replied ?? 0],
                            ["Meetings", s?.meetings ?? 0],
                          ] as const).map(([k, v]) => (
                            <div key={k} className="w-16 text-right">
                              <p className={cn("text-sm font-semibold tabular-nums", v ? "text-gray-950 dark:text-foreground" : "text-gray-400")}>{v.toLocaleString()}</p>
                              <p className="text-[10px] uppercase tracking-[0.06em] text-gray-400">{k}</p>
                            </div>
                          ))}
                          <ArrowRight className="h-4 w-4 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-500" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-5 py-10 text-center text-sm text-gray-500">No segments from {host} right now.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

SitePage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default SitePage;
