/**
 * What each workspace role can do: Admin, Member, Viewer.
 * Roles are fixed; this mirrors backend apps/roles/permissions_defaults.py.
 */
import { Check, Eye, Minus, PencilLine, ShieldCheck, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

type Level = "full" | "work" | "read" | "none";

export const ROLE_INFO = [
  {
    id: "admin",
    label: "Admin",
    icon: ShieldCheck,
    tone: "bg-violet-50 text-violet-700 ring-violet-200/70 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900",
    summary: "Full access, including mailboxes, plan & credits, agent settings and members.",
  },
  {
    id: "member",
    label: "Member",
    icon: UserRound,
    tone: "bg-indigo-50 text-indigo-700 ring-indigo-200/70 dark:bg-indigo-950/40 dark:text-indigo-300 dark:ring-indigo-900",
    summary: "Runs outbound day to day: segments, prospects, replies and meetings.",
  },
  {
    id: "viewer",
    label: "Viewer",
    icon: Eye,
    tone: "bg-gray-50 text-gray-700 ring-gray-200 dark:bg-muted dark:text-muted-foreground dark:ring-border",
    summary: "Can see everything, but can't change anything.",
  },
] as const;

const ROWS: { area: string; detail: string; levels: Record<string, Level> }[] = [
  { area: "Segments & the agent team", detail: "Create segments, change targeting, pause or resume the team", levels: { admin: "full", member: "work", viewer: "read" } },
  { area: "Prospects & companies", detail: "Add, edit and research prospects", levels: { admin: "full", member: "work", viewer: "read" } },
  { area: "Replies & emails", detail: "Approve drafts, reply and send emails", levels: { admin: "full", member: "work", viewer: "read" } },
  { area: "Meetings", detail: "Book and update meetings", levels: { admin: "full", member: "work", viewer: "read" } },
  { area: "Agent behaviour & company", detail: "How the agents write and what you sell", levels: { admin: "full", member: "read", viewer: "read" } },
  { area: "Mailboxes", detail: "Connect and remove sending mailboxes", levels: { admin: "full", member: "read", viewer: "read" } },
  { area: "Plan & credits", detail: "Change plan, buy credits", levels: { admin: "full", member: "read", viewer: "read" } },
  { area: "Members", detail: "Invite people and change roles", levels: { admin: "full", member: "read", viewer: "read" } },
];

const LEVEL: Record<Level, { label: string; icon: typeof Check; className: string }> = {
  full: { label: "Full access", icon: Check, className: "text-emerald-700 dark:text-emerald-300" },
  work: { label: "View & edit", icon: PencilLine, className: "text-indigo-700 dark:text-indigo-300" },
  read: { label: "View only", icon: Eye, className: "text-gray-500" },
  none: { label: "No access", icon: Minus, className: "text-gray-300" },
};

export function RoleBadge({ role, className }: { role?: string | null; className?: string }) {
  const info = ROLE_INFO.find((r) => r.id === role) ?? ROLE_INFO[2];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", info.tone, className)}>
      <info.icon className="h-3 w-3" aria-hidden />
      {info.label}
    </span>
  );
}

export function RolesMatrix({ currentRole }: { currentRole?: string | null }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {ROLE_INFO.map((r) => (
          <div
            key={r.id}
            className={cn(
              "rounded-2xl border bg-white p-4 dark:bg-card",
              currentRole === r.id ? "border-indigo-300 ring-2 ring-indigo-100 dark:border-indigo-800 dark:ring-indigo-950" : "border-gray-200/80 dark:border-border",
            )}
          >
            <div className="flex items-center justify-between">
              <RoleBadge role={r.id} />
              {currentRole === r.id ? <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-300">Your role</span> : null}
            </div>
            <p className="mt-2.5 text-[13px] leading-snug text-gray-600 dark:text-muted-foreground">{r.summary}</p>
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50/60 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400 dark:border-border dark:bg-muted/40">
              <th className="px-4 py-2.5">Area</th>
              {ROLE_INFO.map((r) => (
                <th key={r.id} className="w-36 px-4 py-2.5">{r.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.area} className="border-b border-gray-100 last:border-0 dark:border-border">
                <td className="px-4 py-3">
                  <p className="font-medium text-gray-900 dark:text-foreground">{row.area}</p>
                  <p className="text-xs text-gray-500">{row.detail}</p>
                </td>
                {ROLE_INFO.map((r) => {
                  const level = LEVEL[row.levels[r.id]];
                  return (
                    <td key={r.id} className={cn("px-4 py-3 text-[13px]", level.className)}>
                      <span className="inline-flex items-center gap-1.5">
                        <level.icon className="h-3.5 w-3.5" aria-hidden />
                        {level.label}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">
        Only admins can delete segments, prospects or other records. The workspace owner is always an admin.
      </p>
    </div>
  );
}
