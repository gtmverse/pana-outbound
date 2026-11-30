// @ts-nocheck
import Link from "next/link";
import { UserPlus, CalendarClock, Receipt } from "lucide-react";
import { workspacePath } from "@/lib/workspacePath";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";
import { quotaEnforced } from "@/lib/planUsage";

const actionDefs = [
  {
    path: "/leads/create",
    label: "Capture lead",
    description: "Add a new lead",
    icon: UserPlus,
    className:
      "border-[#e5e7eb] hover:border-[#3f96ff]/40 hover:bg-[#3f96ff]/5",
    iconClass: "text-[#3f96ff]",
    quotaKey: "contacts",
  },
  {
    path: "/demo-bookings",
    label: "Book demo",
    description: "View & schedule demos",
    icon: CalendarClock,
    className:
      "border-[#e5e7eb] hover:border-[#9e13e6]/40 hover:bg-[#9e13e6]/5",
    iconClass: "text-[#9e13e6]",
  },
  {
    path: "/expenses/new",
    label: "Log expense",
    description: "Record a spend",
    icon: Receipt,
    className:
      "border-[#e5e7eb] hover:border-primary/40 hover:bg-primary/5",
    iconClass: "text-primary",
  },
];

export default function DashboardQuickActions({ workspaceId }) {
  const { isQuotaAtLimit, entitlements, billingLoaded } =
    useWorkspaceBilling(workspaceId);
  const contactsLimitReached =
    billingLoaded &&
    quotaEnforced(entitlements) &&
    isQuotaAtLimit("contacts");
  const actions = workspaceId
    ? actionDefs.map((a) => ({ ...a, href: workspacePath(workspaceId, a.path) }))
    : actionDefs.map((a) => ({ ...a, href: "#" }));

  return (
    <div className="w-full min-w-0 rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm">
      <h3 className="mb-3 text-base font-semibold tracking-tight text-gray-900">
        Quick actions
      </h3>
      <div className="flex flex-col gap-2">
        {actions.map(({ href, path, label, description, icon: Icon, className, iconClass, quotaKey }) => {
          const blocked = quotaKey === "contacts" && contactsLimitReached;
          const itemClass = `flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${className}${
            blocked ? " pointer-events-none opacity-50" : ""
          }`;
          const body = (
            <>
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white ${iconClass}`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 text-left">
                <p className="text-sm font-semibold text-[#1a1a1a]">{label}</p>
                <p className="text-xs text-[#6b7280]">
                  {blocked ? "Contact limit reached" : description}
                </p>
              </div>
            </>
          );
          if (blocked) {
            return (
              <div key={path} className={itemClass} aria-disabled="true">
                {body}
              </div>
            );
          }
          return (
            <Link key={path} href={href} className={itemClass}>
              {body}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
