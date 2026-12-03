import { useEffect, useState, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import { Building2, ChevronLeft, ChevronRight, Search } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { AgentAvatar } from "@/components/outbound/agents";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { outbound } from "@/lib/outbound";

function initials(name: string) {
  return (name || "?")
    .split(/[\s.-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function AccountsPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const { data, error, isLoading } = useSWR(
    workspaceId ? ["outbound-accounts", workspaceId, search, page] : null,
    () => outbound.listAccounts(workspaceId as string, { search, page }),
    { keepPreviousData: true },
  );

  if (!workspaceId) return <SectionLoader />;

  const rows = data?.results ?? [];
  const total = data?.count ?? 0;

  return (
    <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
        {/* Intro */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-sm">
                <Building2 className="h-4 w-4" />
              </span>
              <h1 className="text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">Accounts</h1>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              <AgentAvatar id="scout" size="xs" />
              Companies Scout has found prospects at, across all your segments.
            </p>
          </div>
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              aria-label="Search accounts"
              className="h-9 w-full rounded-xl border border-gray-200 bg-white pl-9 pr-3 text-sm outline-none transition-shadow placeholder:text-gray-400 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 dark:border-border dark:bg-card"
              placeholder="Search by name or domain"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="mt-6">
          {isLoading && !data ? (
            <SectionLoader />
          ) : error ? (
            <p className="text-sm text-muted-foreground">Couldn&apos;t load accounts. Refresh and try again.</p>
          ) : !rows.length ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-gray-200 bg-white px-6 py-16 text-center dark:border-border dark:bg-card">
              <AgentAvatar id="scout" size="lg" />
              <h2 className="mt-4 text-base font-semibold text-gray-900 dark:text-foreground">
                {search ? "No accounts match" : "No accounts yet"}
              </h2>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                {search
                  ? "Try a different name or domain."
                  : "Companies appear here as Scout finds prospects for your segments."}
              </p>
              {search ? null : (
                <Button asChild className="mt-4" size="sm">
                  <Link href={workspacePath(workspaceId, "/home")}>Brief the team</Link>
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm dark:border-border dark:bg-card">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead>
                      <tr className="border-b border-gray-100 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400 dark:border-border">
                        <th className="px-5 py-3 font-medium">Company</th>
                        <th className="px-3 py-3 font-medium">Industry</th>
                        <th className="px-3 py-3 text-right font-medium">Employees</th>
                        <th className="px-3 py-3 font-medium">Location</th>
                        <th className="px-3 py-3 text-right font-medium">Prospects</th>
                        <th className="w-10 px-5 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-border">
                      {rows.map((a) => {
                        const href = workspacePath(workspaceId, `/accounts/${a.id}`);
                        return (
                          <tr
                            key={a.id}
                            onClick={() => router.push(href)}
                            className="group cursor-pointer transition-colors hover:bg-gray-50/70 dark:hover:bg-muted/30"
                          >
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-3">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-[11px] font-semibold text-primary">
                                  {initials(a.name || a.domain)}
                                </span>
                                <div className="min-w-0">
                                  <Link
                                    href={href}
                                    onClick={(e) => e.stopPropagation()}
                                    className="font-semibold text-gray-950 group-hover:text-primary dark:text-foreground"
                                  >
                                    {a.name || a.domain}
                                  </Link>
                                  {a.domain ? <p className="truncate text-xs text-muted-foreground">{a.domain}</p> : null}
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3.5 text-gray-700 dark:text-foreground">{a.industry || "—"}</td>
                            <td className="px-3 py-3.5 text-right tabular-nums text-gray-700 dark:text-foreground">
                              {a.employee_count != null ? a.employee_count.toLocaleString() : "—"}
                            </td>
                            <td className="px-3 py-3.5 text-gray-700 dark:text-foreground">
                              {[a.city, a.country].filter(Boolean).join(", ") || "—"}
                            </td>
                            <td className="px-3 py-3.5 text-right">
                              <span className="inline-flex min-w-[1.75rem] justify-center rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium tabular-nums text-sky-700 dark:bg-sky-950/30 dark:text-sky-300">
                                {a.contacts_count ?? 0}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <ChevronRight className="ml-auto h-4 w-4 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-500" />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  <span className="font-medium tabular-nums text-gray-700 dark:text-foreground">{total.toLocaleString()}</span>{" "}
                  {total === 1 ? "account" : "accounts"}
                </span>
                <div className="flex items-center gap-1">
                  <span className="mr-2">Page {page}</span>
                  <button
                    type="button"
                    aria-label="Previous page"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 transition-colors hover:text-gray-950 disabled:opacity-40 dark:border-border dark:bg-card"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next page"
                    disabled={!data?.next}
                    onClick={() => setPage((p) => p + 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 transition-colors hover:text-gray-950 disabled:opacity-40 dark:border-border dark:bg-card"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

AccountsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default AccountsPage;
