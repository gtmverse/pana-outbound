import { useEffect, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import { ArrowLeft, ArrowRight, ExternalLink, Globe, Linkedin } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { AgentAvatar } from "@/components/outbound/agents";
import { useHeader } from "@/lib/HeaderContext";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { outbound } from "@/lib/outbound";

function externalHref(url: string) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

function initials(name: string) {
  return (name || "?")
    .split(/[\s.-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function Tile({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-2xl border border-gray-200/80 bg-white px-4 py-3 dark:border-border dark:bg-card">
      <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{label}</p>
      <div className="mt-0.5 truncate text-2xl font-semibold tabular-nums tracking-tight text-gray-950 dark:text-foreground">
        {value}
      </div>
    </div>
  );
}

function AccountDetailPage() {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const accountId = typeof router.query.id === "string" ? router.query.id : undefined;
  const { setTitle, clearHeader } = useHeader();

  const { data: account, error, isLoading } = useSWR(
    workspaceId && accountId ? ["outbound-account", workspaceId, accountId] : null,
    () => outbound.getAccount(workspaceId as string, accountId as string),
  );

  useEffect(() => {
    if (account) setTitle(account.name || account.domain);
  }, [account, setTitle]);
  useEffect(() => () => clearHeader(), [clearHeader]);

  if (!workspaceId || !accountId || isLoading) return <SectionLoader />;
  if (error || !account) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Couldn&apos;t load this account.{" "}
        <Link className="text-primary hover:underline" href={workspacePath(workspaceId, "/accounts")}>
          Back to accounts
        </Link>
      </div>
    );
  }

  const website = account.website_url || account.domain;
  const location = [account.city, account.country].filter(Boolean).join(", ");
  const prospectsHref = `${workspacePath(workspaceId, "/leads")}?search=${encodeURIComponent(account.name || account.domain)}`;

  return (
    <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
        <Link
          href={workspacePath(workspaceId, "/accounts")}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-gray-950 dark:hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Accounts
        </Link>

        {/* Intro */}
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-sm font-semibold text-white shadow-sm">
              {initials(account.name || account.domain)}
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">
                {account.name || account.domain}
              </h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {[account.industry, location].filter(Boolean).join(" · ") || account.domain}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {website ? (
              <a
                href={externalHref(website)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 transition-colors hover:text-gray-950 hover:shadow-sm dark:border-border dark:bg-card dark:text-foreground"
              >
                <Globe className="h-3.5 w-3.5" /> Website
              </a>
            ) : null}
            {account.linkedin_url ? (
              <a
                href={externalHref(account.linkedin_url)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 transition-colors hover:text-gray-950 hover:shadow-sm dark:border-border dark:bg-card dark:text-foreground"
              >
                <Linkedin className="h-3.5 w-3.5" /> LinkedIn
              </a>
            ) : null}
          </div>
        </div>

        {/* Stats */}
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Prospects" value={account.contacts_count ?? 0} />
          <Tile label="Employees" value={account.employee_count != null ? account.employee_count.toLocaleString() : "—"} />
          <Tile label="Industry" value={<span className="text-base font-semibold">{account.industry || "—"}</span>} />
          <Tile label="Location" value={<span className="text-base font-semibold">{location || "—"}</span>} />
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section>
            <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Details</h2>
            <p className="text-xs text-muted-foreground">What Scout recorded about this company.</p>
            <div className="mt-2.5 rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card">
              <dl className="divide-y divide-gray-100 text-sm dark:divide-border">
                {[
                  ["Domain", account.domain || "—"],
                  [
                    "Website",
                    website ? (
                      <a
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        href={externalHref(website)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {website} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      "—"
                    ),
                  ],
                  [
                    "LinkedIn",
                    account.linkedin_url ? (
                      <a
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        href={externalHref(account.linkedin_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Company page <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      "—"
                    ),
                  ],
                  ["Added", account.created_at ? new Date(account.created_at).toLocaleDateString() : "—"],
                ].map(([k, v]) => (
                  <div key={k as string} className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <dt className="text-xs font-medium uppercase tracking-[0.06em] text-gray-400">{k}</dt>
                    <dd className="min-w-0 truncate text-right font-medium text-gray-800 dark:text-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <aside>
            <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">People here</h2>
            <p className="text-xs text-muted-foreground">Prospects the team is working at this company.</p>
            <Link
              href={prospectsHref}
              className="group mt-2.5 flex items-center gap-3 rounded-2xl border border-gray-200/80 bg-white p-4 transition-all hover:-translate-y-0.5 hover:shadow-md dark:border-border dark:bg-card"
            >
              <AgentAvatar id="scout" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-gray-950 dark:text-foreground">
                  {account.contacts_count ?? 0} {account.contacts_count === 1 ? "prospect" : "prospects"}
                </p>
                <p className="text-xs text-muted-foreground">Found by Scout · view them in Prospects</p>
              </div>
              <ArrowRight className="h-4 w-4 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-600" />
            </Link>
          </aside>
        </div>
      </div>
    </div>
  );
}

AccountDetailPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default AccountDetailPage;
