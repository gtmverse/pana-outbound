import type { ReactElement } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ArrowRight, Building2, Mail, Target } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { AgentSettingsPanel } from "@/components/outbound/agent";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { outbound, type ReplyMode } from "@/lib/outbound";
import { useAccess } from "@/lib/permissions";
import { ViewOnlyNotice } from "@/components/settings/view-only-notice";

const SHORTCUTS = [
  { href: "/settings/company-profile", icon: Building2, title: "Company & offer", text: "What the agent says you sell, and to whom." },
  { href: "/settings/icp", icon: Target, title: "Targeting", text: "The buyer profiles the agent searches for." },
  { href: "/settings/integrations", icon: Mail, title: "Mailboxes", text: "Where emails are sent from and replies are read." },
];

function AgentSettingsPage() {
  const workspaceId = useWorkspaceId();
  const canEdit = useAccess().can("agent", "edit");
  const { data: profile, mutate } = useSWR(
    workspaceId ? ["outbound-company-profile", workspaceId] : null,
    () => outbound.getCompanyProfile(workspaceId as string),
    { shouldRetryOnError: false },
  );

  return (
    <SettingsLayout>
      <div className="mx-auto w-full max-w-3xl space-y-6 p-6 pb-24 sm:p-8">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground">Agent behaviour</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            How your agent answers replies and books meetings. Everything else it works out on its own.
          </p>
        </div>

        {!canEdit ? <ViewOnlyNotice /> : null}
        {workspaceId ? (
          <fieldset disabled={!canEdit} className="min-w-0 disabled:opacity-80">
          <AgentSettingsPanel
            workspaceId={workspaceId}
            bookingUrl={profile?.booking_url || ""}
            replyMode={(profile?.reply_mode as ReplyMode) || "auto"}
            onSaved={() => mutate()}
          />
          </fieldset>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-3">
          {SHORTCUTS.map((s) => (
            <Link
              key={s.href}
              href={workspaceId ? workspacePath(workspaceId, s.href) : "#"}
              className="group rounded-2xl border border-gray-200 bg-white p-4 transition-all hover:border-gray-300 hover:shadow-sm dark:border-border dark:bg-card"
            >
              <s.icon className="h-4 w-4 text-primary" />
              <p className="mt-3 flex items-center gap-1 text-sm font-semibold text-gray-950 dark:text-foreground">
                {s.title}
                <ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{s.text}</p>
            </Link>
          ))}
        </div>
      </div>
    </SettingsLayout>
  );
}

AgentSettingsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};

export default AgentSettingsPage;
