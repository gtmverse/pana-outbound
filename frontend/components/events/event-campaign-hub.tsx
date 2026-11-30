// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import EventLanding from "@/components/events/event-landing";
import EventLeadFollowupEmails from "@/components/events/event-lead-followup-emails";
import EventBadgeDesigner from "@/components/events/event-badge-designer";
import { Button } from "@/components/ui/button";
import apiClient from "@/lib/apiClient";
import { formIdFromEvent } from "@/lib/eventRegistrationForm";
import { isOwnedEvent } from "@/lib/eventCreateFlow";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import {
  recordDetailCardClass,
  recordDetailCardHeaderClass,
} from "@/lib/record-detail-ui";

export const CAMPAIGN_HUB_PANELS = [
  { id: "landing", label: "Landing" },
  { id: "form", label: "Registration" },
  { id: "emails", label: "Emails" },
  { id: "badge", label: "Badge" },
];

export function parseCampaignHubQuery(hub) {
  const raw = Array.isArray(hub) ? hub[0] : hub;
  if (raw === "form" || raw === "emails" || raw === "landing" || raw === "badge") return raw;
  return "landing";
}

function HubAction({ href, children, variant = "outline", external = true }) {
  return (
    <Button type="button" size="sm" variant={variant} className="h-9" asChild>
      <Link href={href}>
        {children}
        {external ? <ExternalLink className="h-3.5 w-3.5 opacity-70" /> : null}
      </Link>
    </Button>
  );
}

function RegistrationPanel({ event, workspaceId }) {
  const formId = formIdFromEvent(event);
  const { data: form, error, isLoading } = useSWR(
    workspaceId && formId ? ["campaign-hub-form", workspaceId, formId] : null,
    () => apiClient.getForm(workspaceId, formId),
  );

  const formHref = formId
    ? workspacePath(workspaceId, `/settings/forms/${formId}`)
    : null;
  const emailHref = formId
    ? workspacePath(workspaceId, `/settings/forms/${formId}?tab=email`)
    : null;
  const landingEditorHref = workspacePath(workspaceId, `/${event.id}/landing`);

  return (
    <div className="mx-auto max-w-6xl">
      <div className={cn(recordDetailCardClass)}>
        <div className={cn("px-4 py-3", recordDetailCardHeaderClass)}>
          <h3 className="text-sm font-semibold text-gray-900">
            Registration form
          </h3>
        </div>
        <div className="px-4 py-4">
          {!formId ? (
            <div className="rounded-lg border border-dashed border-gray-200 bg-gray-50 px-4 py-10 text-center">
              <p className="mx-auto mb-4 max-w-md text-sm text-gray-600">
                No form linked yet. Add a registration block in the landing
                editor to collect sign-ups.
              </p>
              <HubAction href={landingEditorHref} variant="default" external={false}>
                Open landing editor
              </HubAction>
            </div>
          ) : isLoading ? (
            <p className="text-sm text-muted-foreground">Loading form…</p>
          ) : error ? (
            <div className="space-y-3">
              <p className="text-sm text-amber-800">
                Could not load this form. It may have been deleted — relink it
                in the landing editor.
              </p>
              <HubAction href={landingEditorHref} external={false}>
                Open landing editor
              </HubAction>
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-base font-semibold text-gray-900">
                  {form?.name || "Registration form"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  <span className="capitalize">{form?.status || "—"}</span>
                  {form?.module ? (
                    <span className="capitalize"> · {form.module}</span>
                  ) : null}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                {formHref ? (
                  <HubAction href={formHref} variant="default">
                    Edit form
                  </HubAction>
                ) : null}
                {emailHref ? (
                  <HubAction href={emailHref}>Thank-you email</HubAction>
                ) : null}
                <HubAction href={landingEditorHref} external={false}>
                  Change on landing
                </HubAction>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function EmailsPanel({ event, workspaceId, onEventUpdated }) {
  const formId = formIdFromEvent(event);
  const emailHref = formId
    ? workspacePath(workspaceId, `/settings/forms/${formId}?tab=email`)
    : null;
  const templatesHref = workspacePath(
    workspaceId,
    "/settings/email-templates",
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <EventLeadFollowupEmails
        event={event}
        workspaceId={workspaceId}
        onEventUpdated={onEventUpdated}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-0.5 text-xs text-muted-foreground">
        <span>Also for this event:</span>
        <Link
          href={templatesHref}
          className="inline-flex items-center gap-1 font-medium text-gray-700 underline-offset-2 hover:underline"
        >
          Registration confirmation templates
          <ExternalLink className="h-3 w-3 opacity-70" />
        </Link>
        {emailHref ? (
          <Link
            href={emailHref}
            className="inline-flex items-center gap-1 font-medium text-gray-700 underline-offset-2 hover:underline"
          >
            Form thank-you email
            <ExternalLink className="h-3 w-3 opacity-70" />
          </Link>
        ) : (
          <span className="text-muted-foreground/80">
            Form thank-you — link a registration form first
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Per-event campaign hub: Landing | Registration | Emails | Badge.
 * Reuses existing editors; no new send pipelines.
 */
export default function EventCampaignHub({
  event,
  workspaceId,
  workspaceSlug,
  subdomainEnabled,
  onEventUpdated,
}) {
  const router = useRouter();
  // Badges are printed for attendees of events we run, so sponsored events skip them.
  const showBadge = isOwnedEvent(event);
  const [rawPanel, setPanel] = useState(() =>
    parseCampaignHubQuery(router.query.hub),
  );
  const panel = rawPanel === "badge" && !showBadge ? "landing" : rawPanel;

  useEffect(() => {
    if (!router.isReady) return;
    setPanel(parseCampaignHubQuery(router.query.hub));
  }, [router.isReady, router.query.hub]);

  const setHubPanel = (id) => {
    setPanel(id);
    router.replace(
      {
        pathname: router.pathname,
        query: { ...router.query, tab: "landing", hub: id },
      },
      undefined,
      { shallow: true },
    );
  };

  const tabs = useMemo(
    () =>
      CAMPAIGN_HUB_PANELS.filter((t) => t.id !== "badge" || showBadge).map((t) => ({
        id: t.id,
        label: t.label,
      })),
    [showBadge],
  );

  return (
    <div className="space-y-5">
      <div className="mx-auto max-w-6xl">
        <div
          className="flex gap-1 border-b border-gray-200"
          role="tablist"
          aria-label="Campaign hub sections"
        >
          {tabs.map((tab) => {
            const isActive = panel === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setHubPanel(tab.id)}
                className={cn(
                  "-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors",
                  isActive
                    ? "border-primary text-primary"
                    : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-900",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {panel === "landing" ? (
        <EventLanding
          event={event}
          workspaceId={workspaceId}
          workspaceSlug={workspaceSlug}
          subdomainEnabled={subdomainEnabled}
          onEventUpdated={onEventUpdated}
        />
      ) : null}

      {panel === "form" ? (
        <RegistrationPanel event={event} workspaceId={workspaceId} />
      ) : null}

      {panel === "badge" ? (
        <EventBadgeDesigner
          event={event}
          workspaceId={workspaceId}
          onEventUpdated={onEventUpdated}
          defaultEditing={router.query.edit === "1"}
        />
      ) : null}

      {panel === "emails" ? (
        <EmailsPanel
          event={event}
          workspaceId={workspaceId}
          onEventUpdated={onEventUpdated}
        />
      ) : null}
    </div>
  );
}
