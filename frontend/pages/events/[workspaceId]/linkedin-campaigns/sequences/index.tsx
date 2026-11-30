import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import { Plus, Trash2 } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useHeader } from "@/lib/HeaderContext";
import {
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsEntityPagination,
  formatSettingsDateTime,
} from "@/components/settings/settings-entity-ui";
import { LinkedInStatusBadge } from "@/components/linkedin-campaigns/LinkedInStatusBadge";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import toast from "react-hot-toast";
import { DEFAULT_PAGE_SIZE } from "@/components/ui/table-list-pagination";

export function LinkedInCampaignsContent() {
  const router = useRouter();
  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());

  const rawWs = router.query.workspaceId;
  const workspaceId =
    typeof rawWs === "string" ? rawWs : Array.isArray(rawWs) ? rawWs[0] : userData?.active_workspace?.id;

  const { data: sequencesData, isLoading: loadingSequences, mutate: mutateSequences } = useSWR(
    workspaceId ? ["linkedin-sequences", workspaceId] : null,
    () => apiClient.get(`/v1/${workspaceId}/linkedin-sequences/`).then((r) => r.results ?? r.data ?? r ?? [])
  );

  const [sequencePage, setSequencePage] = useState(1);
  const [sequencePageSize, setSequencePageSize] = useState(DEFAULT_PAGE_SIZE);

  const sequences = Array.isArray(sequencesData) ? sequencesData : [];
  const sequenceTotalCount = sequences.length;
  const sequenceTotalPages = Math.ceil(sequenceTotalCount / sequencePageSize) || 1;
  const sequenceRangeStart = sequenceTotalCount === 0 ? 0 : (sequencePage - 1) * sequencePageSize + 1;
  const sequenceRangeEnd = Math.min(sequencePage * sequencePageSize, sequenceTotalCount);
  const paginatedSequences = sequences.slice((sequencePage - 1) * sequencePageSize, sequencePage * sequencePageSize);

  useEffect(() => {
    setTitle("LinkedIn Campaigns");
    setSubtitle(null);
    setActions(null);
    return () => clearHeader();
  }, [setTitle, setSubtitle, setActions, clearHeader]);

  if (!workspaceId) return <InlineLoader />;

  return (
    <div className="space-y-6 p-6 max-w-5xl mx-auto">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 bg-card border border-border/60 rounded-2xl p-5 shadow-sm">
          <div>
            <h2 className="text-[15px] font-semibold text-foreground">Campaigns</h2>
            <p className="text-[13px] text-muted-foreground mt-1">
              Automate outreach workflows across your CRM contacts.
            </p>
          </div>
          <Button
            onClick={() => router.push(workspacePath(workspaceId, "/linkedin-campaigns/sequences/create"))}
            className="bg-orange-500 hover:bg-orange-600 text-white font-medium shadow-sm gap-1.5 rounded-xl text-xs h-9 px-4"
          >
            <Plus className="h-4 w-4" />
            Create Campaign
          </Button>
        </div>

        <SettingsEntityTableShell>
          <TableHeader>
            <TableRow>
              <SettingsEntityTableHead>NAME</SettingsEntityTableHead>
              <SettingsEntityTableHead>TEMPLATE BLUEPRINT</SettingsEntityTableHead>
              <SettingsEntityTableHead>STATUS</SettingsEntityTableHead>
              <SettingsEntityTableHead>ENROLLMENTS</SettingsEntityTableHead>
              <SettingsEntityTableHead>UPDATED</SettingsEntityTableHead>
              <SettingsEntityTableHead className="w-12 text-right"></SettingsEntityTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loadingSequences ? (
              <SettingsEntityEmptyRow colSpan={6} message="Loading..." />
            ) : sequences.length === 0 ? (
              <SettingsEntityEmptyRow
                colSpan={6}
                message="No campaigns yet. Click Create Campaign above to build your first workflow."
              />
            ) : (
              paginatedSequences.map((s) => (
                <TableRow
                  key={s.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => router.push(workspacePath(workspaceId, `/linkedin-campaigns/sequences/${s.id}`))}
                >
                  <SettingsEntityTableCell className="font-semibold text-foreground">
                    {s.name}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="text-muted-foreground">
                    Manual Custom
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <LinkedInStatusBadge status={s.status} size="sm" />
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="text-muted-foreground">
                    {s.enrollment_count ?? 0} Lead(s)
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="text-muted-foreground">
                    {formatSettingsDateTime(s.updated_at)}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="text-right">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-muted-foreground hover:text-red-500 hover:bg-red-50"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!confirm(`Delete campaign "${s.name}"?`)) return;
                        try {
                          await apiClient.delete(`/v1/${workspaceId}/linkedin-sequences/${s.id}/`);
                          mutateSequences();
                          toast.success("Campaign deleted");
                        } catch (err) {
                          toast.error(err?.message || "Failed to delete");
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </SettingsEntityTableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </SettingsEntityTableShell>

        <SettingsEntityPagination
          show={!loadingSequences}
          rangeStart={sequenceRangeStart}
          rangeEnd={sequenceRangeEnd}
          totalCount={sequenceTotalCount}
          currentPage={sequencePage}
          totalPages={sequenceTotalPages}
          onPageChange={setSequencePage}
          pageSize={sequencePageSize}
          onPageSizeChange={(size) => {
            setSequencePageSize(size);
            setSequencePage(1);
          }}
          itemLabel="campaign"
        />
      </div>
    </div>
  );
}

export default function LinkedInCampaignsPage() {
  return (
    <MainLayout>
      <LinkedInCampaignsContent />
    </MainLayout>
  );
}

LinkedInCampaignsPage.getLayout = function getLayout(page) {
  return page;
};
