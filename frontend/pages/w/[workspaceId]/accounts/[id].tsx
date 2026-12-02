import { useEffect, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import { ExternalLink } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { Panel, StatTile } from "@/components/outbound/outbound-ui";
import { useHeader } from "@/lib/HeaderContext";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { outbound } from "@/lib/outbound";

function externalHref(url: string) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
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
      <div className="p-6 text-sm text-gray-500">
        Couldn&apos;t load this account.{" "}
        <Link className="text-primary hover:underline" href={workspacePath(workspaceId, "/accounts")}>
          Back to accounts
        </Link>
      </div>
    );
  }

  const website = account.website_url || account.domain;

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Prospects" value={account.contacts_count ?? 0} />
        <StatTile
          label="Employees"
          value={account.employee_count != null ? account.employee_count.toLocaleString() : "—"}
        />
        <StatTile label="Industry" value={<span className="text-base">{account.industry || "—"}</span>} />
        <StatTile
          label="Location"
          value={<span className="text-base">{[account.city, account.country].filter(Boolean).join(", ") || "—"}</span>}
        />
      </div>
      <Panel title="Details">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-gray-500">Domain</dt>
            <dd className="font-medium">{account.domain || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">Website</dt>
            <dd>
              {website ? (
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
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">LinkedIn</dt>
            <dd>
              {account.linkedin_url ? (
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
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">Added</dt>
            <dd className="font-medium">
              {account.created_at ? new Date(account.created_at).toLocaleDateString() : "—"}
            </dd>
          </div>
        </dl>
        <div className="mt-4 border-t border-gray-100 pt-3 text-xs">
          <Link
            className="font-medium text-primary hover:underline"
            href={`${workspacePath(workspaceId, "/leads")}?search=${encodeURIComponent(account.name || account.domain)}`}
          >
            View prospects at this company →
          </Link>
        </div>
      </Panel>
    </div>
  );
}

AccountDetailPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default AccountDetailPage;
