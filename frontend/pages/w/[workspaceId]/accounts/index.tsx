import { useEffect, useState, type ReactElement } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Building2, Search } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionLoader } from "@/components/ui/loader";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { outbound } from "@/lib/outbound";

function AccountsPage() {
  const workspaceId = useWorkspaceId();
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

  return (
    <div className="space-y-4 p-6">
      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <Input
          aria-label="Search accounts"
          className="pl-9"
          placeholder="Search by name or domain"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {isLoading && !data ? (
        <SectionLoader />
      ) : error ? (
        <p className="text-sm text-gray-500">Couldn&apos;t load accounts. Refresh and try again.</p>
      ) : !rows.length ? (
        <div className="flex flex-col items-center py-20 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-50 text-sky-600">
            <Building2 className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-gray-900 dark:text-foreground">
            {search ? "No accounts match" : "No accounts yet"}
          </h2>
          <p className="mt-1 max-w-md text-sm text-gray-500">
            {search
              ? "Try a different name or domain."
              : "Companies appear here as autopilot campaigns source prospects."}
          </p>
          {search ? null : (
            <Button asChild className="mt-4" size="sm">
              <Link href={workspacePath(workspaceId, "/autopilot/setup")}>Set up a campaign</Link>
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-border dark:bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Company</TableHead>
                  <TableHead>Industry</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Prospects</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <Link
                        className="font-medium text-gray-900 hover:underline dark:text-foreground"
                        href={workspacePath(workspaceId, `/accounts/${a.id}`)}
                      >
                        {a.name || a.domain}
                      </Link>
                      {a.domain ? <p className="text-xs text-gray-500">{a.domain}</p> : null}
                    </TableCell>
                    <TableCell>{a.industry || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {a.employee_count != null ? a.employee_count.toLocaleString() : "—"}
                    </TableCell>
                    <TableCell>{[a.city, a.country].filter(Boolean).join(", ") || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{a.contacts_count ?? 0}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between text-xs text-gray-500">
            <span>{(data?.count ?? 0).toLocaleString()} accounts</span>
            <div className="flex items-center gap-2">
              <span>Page {page}</span>
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button size="sm" variant="outline" disabled={!data?.next} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

AccountsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default AccountsPage;
