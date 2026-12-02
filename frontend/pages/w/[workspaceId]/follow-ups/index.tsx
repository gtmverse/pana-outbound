import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import {
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Pencil,
  Users,
} from "lucide-react";
import toast from "react-hot-toast";
import MainLayout from "@/components/main-layout";
import { IndividualFollowUpForm } from "@/components/individual/IndividualFollowUpForm";
import {
  IndividualEmptyState,
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  FOLLOW_UP_STATUSES,
  getIndividualFollowUpSummary,
  listIndividualFollowUps,
  updateIndividualFollowUp,
  type FollowUpBucket,
  type FollowUpStatus,
  type IndividualFollowUp,
} from "@/lib/individualFollowUps";
import { useHeader } from "@/lib/HeaderContext";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 10;

const BUCKETS: { id: FollowUpBucket; label: string; countKey: "all" | "due_now" | "this_week" | "upcoming" | "completed" }[] = [
  { id: "all", label: "All", countKey: "all" },
  { id: "due_now", label: "Due now", countKey: "due_now" },
  { id: "this_week", label: "This week", countKey: "this_week" },
  { id: "upcoming", label: "Upcoming", countKey: "upcoming" },
  { id: "completed", label: "Completed", countKey: "completed" },
];

const STATUS_CLASS: Record<FollowUpStatus, string> = {
  todo: "bg-gray-100 text-gray-600",
  in_progress: "bg-amber-50 text-amber-700",
  completed: "bg-sky-50 text-sky-700",
  blocked: "bg-rose-50 text-rose-700",
  cancelled: "bg-gray-100 text-gray-500",
};

function statusLabel(status: FollowUpStatus) {
  return FOLLOW_UP_STATUSES.find((item) => item.value === status)?.label || status;
}

function formatWhen(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const now = new Date();
  const startOf = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const diff = Math.round((startOf(date) - startOf(now)) / 86400000);
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Tomorrow, ${time}`;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function SummaryCard({
  label,
  value,
  active,
  onClick,
  icon: Icon,
}: {
  label: string;
  value: number;
  active: boolean;
  onClick: () => void;
  icon: typeof Clock;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-xl border bg-white p-4 text-left transition-colors",
        active ? "border-primary ring-1 ring-primary" : "border-gray-200 hover:border-gray-300",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-gray-500">{label}</p>
        <Icon className="h-4 w-4 text-gray-400" />
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-gray-900">{value}</p>
    </button>
  );
}

function FollowUpsPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const { setActions, clearHeader } = useHeader();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<IndividualFollowUp | null>(null);
  const [bucket, setBucket] = useState<FollowUpBucket>("all");
  const [status, setStatus] = useState("all");
  const [eventName, setEventName] = useState("all");
  const [tag, setTag] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    setActions(
      <Button
        size="sm"
        onClick={() => {
          setEditing(null);
          setOpen(true);
        }}
      >
        Add follow-up
      </Button>,
    );
    return () => clearHeader();
  }, [setActions, clearHeader]);

  const listKey = workspaceId
    ? ["individual-follow-ups", workspaceId, bucket, status, eventName, tag, query, page]
    : null;
  const { data, error, isLoading, mutate } = useSWR(listKey, () =>
    listIndividualFollowUps(workspaceId!, {
      bucket,
      status: status === "all" ? undefined : status,
      event: eventName === "all" ? undefined : eventName,
      tag: tag === "all" ? undefined : tag,
      q: query.trim() || undefined,
      page,
      page_size: PAGE_SIZE,
    }),
  );
  const { data: summary, mutate: mutateSummary } = useSWR(
    workspaceId ? ["individual-follow-ups-summary", workspaceId] : null,
    () => getIndividualFollowUpSummary(workspaceId!),
  );

  const rows = useMemo(
    () => (Array.isArray(data?.results) ? data.results : []),
    [data],
  );
  const count = data?.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE));

  function showBucket(next: FollowUpBucket) {
    setBucket(next);
    setStatus("all");
    setPage(1);
  }

  function refresh() {
    void mutate();
    void mutateSummary();
  }

  function openEditor(row: IndividualFollowUp | null) {
    setEditing(row);
    setOpen(true);
  }

  async function markCompleted(row: IndividualFollowUp) {
    if (!workspaceId) return;
    try {
      await updateIndividualFollowUp(workspaceId, row.id, { status: "completed" });
      toast.success("Marked completed");
      refresh();
    } catch (completeError) {
      toast.error(completeError instanceof Error ? completeError.message : "Could not update follow-up");
    }
  }

  return (
    <IndividualWorkspacePage wide>
      {!summary && isLoading && !error ? (
        <IndividualPageLoading />
      ) : error && !data ? (
        <IndividualEmptyState
          icon={CalendarClock}
          title="Could not load follow-ups"
          description={error instanceof Error ? error.message : "Follow-ups did not load."}
        />
      ) : (
        <div className="grid min-w-0 gap-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard
                label="Due now"
                value={summary?.due_now ?? 0}
                active={status === "all" && bucket === "due_now"}
                icon={Clock}
                onClick={() => showBucket("due_now")}
              />
              <SummaryCard
                label="This week"
                value={summary?.this_week ?? 0}
                active={status === "all" && bucket === "this_week"}
                icon={CalendarClock}
                onClick={() => showBucket("this_week")}
              />
              <SummaryCard
                label="Completed"
                value={summary?.completed ?? 0}
                active={status === "all" && bucket === "completed"}
                icon={CheckCircle2}
                onClick={() => showBucket("completed")}
              />
              <SummaryCard
                label="Meetings booked"
                value={summary?.meetings_booked ?? 0}
                active={false}
                icon={Users}
                onClick={() => showBucket("all")}
              />
            </div>

            <div className="flex flex-wrap gap-2 border-b border-gray-200">
              {BUCKETS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={cn(
                    "-mb-px border-b-2 px-3 py-2 text-sm",
                    status === "all" && bucket === item.id
                      ? "border-primary font-semibold text-primary"
                      : "border-transparent font-medium text-gray-500 hover:text-gray-800",
                  )}
                  onClick={() => showBucket(item.id)}
                >
                  {item.label}
                  <span className="ml-1 text-gray-400">{summary?.[item.countKey] ?? 0}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Search by name, company, or event"
                aria-label="Search follow-ups"
                className="max-w-xs"
              />
              <Select
                value={eventName}
                onValueChange={(value) => {
                  setEventName(value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-40" aria-label="Event">
                  <SelectValue placeholder="All events" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All events</SelectItem>
                  {(summary?.events || []).map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={status}
                onValueChange={(value) => {
                  setStatus(value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-40" aria-label="Status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {FOLLOW_UP_STATUSES.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={tag}
                onValueChange={(value) => {
                  setTag(value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-36" aria-label="Tag">
                  <SelectValue placeholder="All tags" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All tags</SelectItem>
                  {(summary?.tags || []).map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isLoading ? (
              <div className="flex h-40 items-center justify-center rounded-xl border border-gray-200 bg-white text-sm text-gray-500">
                Loading follow-ups
              </div>
            ) : count === 0 ? (
              <IndividualEmptyState
                icon={CalendarClock}
                title="No follow-ups"
                description="Add a follow-up for a contact to track the next conversation."
              />
            ) : (
              <div className="grid gap-3">
                <Table containerClassName="rounded-xl bg-white" className="w-full min-w-[880px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-5">Contact</TableHead>
                      <TableHead className="px-5">Company</TableHead>
                      <TableHead className="px-5">Event</TableHead>
                      <TableHead className="px-5">Next follow-up</TableHead>
                      <TableHead className="px-5">Status</TableHead>
                      <TableHead className="px-5 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="px-5">
                          <p className="font-medium text-gray-900">{row.contact_name}</p>
                          {row.job_title ? <p className="text-sm text-gray-500">{row.job_title}</p> : null}
                        </TableCell>
                        <TableCell className="px-5 text-gray-700">{row.company || "—"}</TableCell>
                        <TableCell className="px-5 text-gray-700">{row.event_name || "—"}</TableCell>
                        <TableCell className="whitespace-nowrap px-5 text-gray-700">
                          {formatWhen(row.next_follow_up_at)}
                        </TableCell>
                        <TableCell className="px-5">
                          <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_CLASS[row.status])}>
                            {statusLabel(row.status)}
                          </span>
                        </TableCell>
                        <TableCell className="px-5 text-right">
                          <div className="flex justify-end gap-1">
                            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Edit follow-up" onClick={() => openEditor(row)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Edit notes" onClick={() => openEditor(row)}>
                              <FileText className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label="Mark completed"
                              disabled={row.status === "completed"}
                              onClick={() => void markCompleted(row)}
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="flex items-center justify-between gap-3 text-sm text-gray-500">
                  <span>
                    {count} {count === 1 ? "follow-up" : "follow-ups"}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                      Previous
                    </Button>
                    <span>
                      Page {page} of {pageCount}
                    </span>
                    <Button type="button" size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>
                      Next
                    </Button>
                  </div>
                </div>
              </div>
            )}
        </div>
      )}
      {workspaceId ? (
        <IndividualFollowUpForm
          open={open}
          workspaceId={workspaceId}
          followUp={editing}
          onOpenChange={setOpen}
          onSaved={refresh}
        />
      ) : null}
    </IndividualWorkspacePage>
  );
}

FollowUpsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default FollowUpsPage;
