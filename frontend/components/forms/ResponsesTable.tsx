// @ts-nocheck
import { useState, useEffect } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { apiClient } from "@/lib/apiClient";
import { format } from "date-fns";
import {
  Download,
  UserPlus,
  Search,
  CheckCircle2,
  MoreHorizontal,
  Ban,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InlineLoader } from "@/components/ui/loader";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";
import { formatAttributionSummary } from "@/lib/formAttribution";
import { FormField, NON_INPUT_FIELD_TYPES } from "./field-types";

function isNonInputType(t: string) {
  return (NON_INPUT_FIELD_TYPES as readonly string[]).includes(t);
}

interface ResponsesTableProps {
  workspaceId: string;
  formId: string;
  fields: FormField[];
}

type Folder = "inbox" | "spam";

const PAGE_SIZE = 10;

async function fetchAllSubmissionsForExport(
  workspaceId,
  formId,
  { folder, search }
) {
  const acc = [];
  let page = 1;
  const pageSize = 100;
  while (page < 200) {
    const params = {
      folder,
      page,
      page_size: pageSize,
      ...(search?.trim() ? { search: search.trim() } : {}),
    };
    const res = await apiClient.getFormSubmissions(workspaceId, formId, params);
    const chunk = Array.isArray(res) ? res : res?.results ?? [];
    acc.push(...chunk);
    const hasNext = !!res?.next;
    if (!hasNext || chunk.length === 0) break;
    page += 1;
  }
  return acc;
}

export default function ResponsesTable({
  workspaceId,
  formId,
  fields,
}: ResponsesTableProps) {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [folder, setFolder] = useState<Folder>("inbox");
  const [page, setPage] = useState(1);
  const [converting, setConverting] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, folder]);

  const swrKey =
    workspaceId && formId
      ? [
          "form-submissions",
          workspaceId,
          formId,
          folder,
          page,
          PAGE_SIZE,
          debouncedSearch.trim(),
        ]
      : null;

  const { data, isLoading } = useSWR(
    swrKey,
    () =>
      apiClient.getFormSubmissions(workspaceId, formId, {
        folder,
        page,
        page_size: PAGE_SIZE,
        ...(debouncedSearch.trim()
          ? { search: debouncedSearch.trim() }
          : {}),
      })
  );

  const invalidateSubmissions = () =>
    globalMutate(
      (key) =>
        Array.isArray(key) &&
        key[0] === "form-submissions" &&
        key[1] === workspaceId &&
        key[2] === formId,
      undefined,
      { revalidate: true }
    ).then(() =>
      Promise.all([
        globalMutate(["form-analytics", workspaceId, formId]),
      ])
    );

  const isPaged = data && typeof data === "object" && !Array.isArray(data) && Array.isArray(data.results);
  const submissions = isPaged
    ? data.results
    : Array.isArray(data)
      ? data
      : data?.results ?? [];

  const totalCount = isPaged ? data.count ?? submissions.length : submissions.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const handleConvertToLead = async (submissionId: string) => {
    setConverting(submissionId);
    try {
      const result = await apiClient.convertSubmissionToLead(
        workspaceId,
        formId,
        submissionId,
      );
      await invalidateSubmissions();
      const pass = result?.attendee_pass;
      if (pass?.badge_url) {
        toast.success(
          (t) => (
            <span>
              Lead created.{" "}
              <a
                href={pass.badge_url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium"
                onClick={() => toast.dismiss(t.id)}
              >
                View attendee pass
              </a>
            </span>
          ),
          { duration: 8000 },
        );
      } else {
        toast.success("Lead created.");
      }
    } catch {
      toast.error("Could not convert to lead.");
    } finally {
      setConverting(null);
    }
  };

  const toggleSpam = async (submissionId: string, isSpam: boolean) => {
    await apiClient.patchFormSubmission(workspaceId, formId, submissionId, {
      is_spam: isSpam,
    });
    await invalidateSubmissions();
  };

  const exportCSV = async () => {
    if (!fields.length) return;
    setExporting(true);
    try {
      const rowsAll = await fetchAllSubmissionsForExport(workspaceId, formId, {
        folder,
        search: debouncedSearch,
      });
      if (!rowsAll.length) return;

      const dataFields = fields.filter((f) => !isNonInputType(f.type));
      const labelRow = [
        ...dataFields.map((f) => f.label),
        "Source / UTM",
        "Referrer",
        "Submitted At",
      ];
      const rows = rowsAll.map((s) => [
        ...dataFields.map((f) => {
          const v = s.data?.[f.id];
          if (v == null) return "";
          if (Array.isArray(v)) return v.join("; ");
          if (typeof v === "boolean") return v ? "Yes" : "No";
          return String(v);
        }),
        formatAttributionSummary(s.attribution),
        s.attribution?.referrer || "",
        format(new Date(s.submitted_at), "yyyy-MM-dd HH:mm"),
      ]);
      const csv = [labelRow, ...rows]
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
        .join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `form-responses-${formId}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const visibleFields = fields.filter((f) => !isNonInputType(f.type));

  const emptyCopy = debouncedSearch.trim()
    ? "Nothing matches your search."
    : folder === "spam"
      ? "No spam submissions."
      : "No responses yet.";

  if (isLoading) {
    return (
      <div className="flex justify-center py-24 bg-slate-50">
        <InlineLoader />
      </div>
    );
  }

  return (
    <div className="min-h-full bg-slate-50">
      <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Responses</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Search and paginate submissions. Export includes all matching rows in this folder.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <Tabs value={folder} onValueChange={(v) => setFolder(v as Folder)}>
            <TabsList className="bg-white border border-gray-200 p-0.5 h-9 rounded-lg">
              <TabsTrigger value="inbox" className="text-xs px-4 rounded-md data-[state=active]:bg-gray-100">
                Inbox
              </TabsTrigger>
              <TabsTrigger value="spam" className="text-xs px-4 rounded-md data-[state=active]:bg-gray-100">
                Spam
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex items-center gap-2 flex-1 sm:justify-end">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search responses…"
                className="pl-9 h-9 text-sm bg-white"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-9 text-xs shrink-0"
              onClick={exportCSV}
              disabled={exporting || totalCount === 0}
            >
              <Download className="w-3.5 h-3.5 mr-1" />
              {exporting ? "…" : "CSV"}
            </Button>
          </div>
        </div>

        {submissions.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-16 text-center">
            <p className="text-sm text-gray-500">{emptyCopy}</p>
          </div>
        ) : (
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden space-y-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-gray-200">
                    <th className="w-12 text-left py-3.5 px-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500">#</th>
                    {visibleFields.map((f) => (
                      <th key={f.id} className="text-left py-3.5 px-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap">
                        {f.label}
                      </th>
                    ))}
                    <th className="text-left py-3.5 px-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap">Source</th>
                    <th className="text-left py-3.5 px-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap">Submitted</th>
                    <th className="text-left py-3.5 px-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap">Lead</th>
                    <th className="w-14 text-right py-3.5 px-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {submissions.map((s, idx) => (
                    <tr key={s.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 text-gray-400 text-xs tabular-nums">
                        {(page - 1) * PAGE_SIZE + idx + 1}
                      </td>
                      {visibleFields.map((f) => {
                        const raw = s.data?.[f.id];
                        let cell = "—";
                        if (raw != null) {
                          if (f.type === "checkbox") cell = raw ? "Yes" : "No";
                          else if (Array.isArray(raw)) cell = raw.join(", ");
                          else cell = String(raw);
                        }
                        return (
                          <td key={f.id} className="py-3 px-4 text-gray-800 max-w-[220px] truncate" title={cell}>
                            {cell}
                          </td>
                        );
                      })}
                      <td className="py-3 px-4 text-gray-600 text-xs max-w-[180px] truncate" title={formatAttributionSummary(s.attribution)}>
                        {formatAttributionSummary(s.attribution)}
                      </td>
                      <td className="py-3 px-4 text-gray-500 text-xs whitespace-nowrap tabular-nums">
                        {format(new Date(s.submitted_at), "MMM d, yyyy HH:mm")}
                      </td>
                      <td className="py-3 px-4">
                        {s.converted_to_lead ? (
                          <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Converted
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleConvertToLead(s.id)}
                            disabled={converting === s.id}
                            className={cn(
                              "inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline",
                              converting === s.id && "opacity-50 cursor-wait"
                            )}
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            {converting === s.id ? "Converting…" : "Convert to lead"}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-2 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                              <MoreHorizontal className="w-4 h-4 text-gray-500" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            {folder === "inbox" ? (
                              <DropdownMenuItem onClick={() => toggleSpam(s.id, true)} className="text-xs cursor-pointer">
                                <Ban className="w-3.5 h-3.5 mr-2 text-amber-600" />
                                Move to spam
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onClick={() => toggleSpam(s.id, false)} className="text-xs cursor-pointer">
                                Move to inbox
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {isPaged && totalCount > 0 && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-100 bg-slate-50/50">
                <p className="text-xs text-gray-500 tabular-nums">
                  Showing {(page - 1) * PAGE_SIZE + 1}–
                  {Math.min(page * PAGE_SIZE, totalCount)} of {totalCount}
                  <span className="text-gray-400 ml-2">
                    (page {page} of {totalPages})
                  </span>
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
