// @ts-nocheck
import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowLeft, Bot, Building2, Database, Globe, Shield, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { getLastWorkspaceId } from "@/lib/lastWorkspace";
import { workspacePath } from "@/lib/workspacePath";
import { canAccess } from "@/lib/platform/navAccess";

const NAV = [
  {
    id: "directory",
    label: "Event directory",
    href: "/platform/event-directory",
    icon: Database,
    minRole: "viewer",
  },
  {
    id: "site-scrapes",
    label: "Site scraper",
    href: "/platform/site-scrapes",
    icon: Globe,
    minRole: "viewer",
  },
  {
    id: "workspaces",
    label: "Workspaces/Users",
    href: "/platform/workspaces",
    icon: Building2,
    minRole: "viewer",
  },
  {
    id: "agent",
    label: "Research agent",
    href: "/platform/agent",
    icon: Bot,
    minRole: "editor",
  },
  {
    id: "admins",
    label: "Portal admins",
    href: "/platform/admins",
    icon: Users,
    minRole: "admin",
  },
];

export default function PlatformLayout({ children, title = "Platform" }) {
  const router = useRouter();
  const { data: access } = useSWR("platform-access", () =>
    apiClient.getPlatformAccess(),
  );
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const role = access?.role || "viewer";

  const backHref =
    userData?.active_workspace?.id || getLastWorkspaceId()
      ? workspacePath(
          userData?.active_workspace?.id || getLastWorkspaceId(),
          "/dashboard",
        )
      : "/";

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50">
      <aside className="flex w-56 shrink-0 flex-col border-r border-gray-200 bg-white">
        <div className="border-b border-gray-200 px-4 py-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Shield className="h-4 w-4 text-violet-600" />
            Platform admin
          </div>
          <p className="mt-1 text-xs text-gray-500">Curated event data</p>
        </div>
        <nav className="flex-1 space-y-1 p-2">
          {NAV.filter((item) => canAccess(role, item.minRole)).map((item) => {
            const active =
              router.pathname.startsWith(item.href) ||
              (item.id === "workspaces" &&
                router.pathname.startsWith("/platform/credits"));
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-violet-50 text-violet-700"
                    : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-gray-200 p-3 text-xs text-gray-500">
          Role: <span className="font-medium text-gray-700">{role}</span>
        </div>
      </aside>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-6 py-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-gray-600"
            onClick={() => router.push(backHref)}
          >
            <ArrowLeft className="h-4 w-4" />
            Back to app
          </Button>
          <h1 className="text-lg font-semibold text-gray-900">{title}</h1>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-6">
          {children}
        </div>
      </main>
    </div>
  );
}
