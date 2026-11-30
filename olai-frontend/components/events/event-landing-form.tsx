// @ts-nocheck
import { useMemo } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ExternalLink } from "lucide-react";

import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InlineLoader } from "@/components/ui/loader";
import {
  EventFormSection,
  EventFormLabel,
} from "@/components/events/event-form-ui";

const WORKSPACE_DEFAULT = "__workspace_default__";

interface EventLandingFormProps {
  formData: any;
  updateFormData: (updates: any) => void;
  workspaceId?: string;
}

/**
 * Create event step: pick landing template and enable public page on create.
 * Summary page shows the live URL after the event is saved.
 */
export function EventLandingForm({
  formData,
  updateFormData,
  workspaceId,
}: EventLandingFormProps) {
  const { data: templatesRaw, isLoading } = useSWR(
    workspaceId ? ["landing-pages", workspaceId, "event-create"] : null,
    () => apiClient.getLandingPages(workspaceId, { scope: "templates" }),
  );

  const templates = useMemo(() => {
    const rows = Array.isArray(templatesRaw)
      ? templatesRaw
      : templatesRaw?.results ?? [];
    return rows.map((t) => ({
      id: String(t.id),
      name: t.name || "Untitled",
      is_default: Boolean(t.is_default),
      status: t.status || "draft",
    }));
  }, [templatesRaw]);

  const defaultTemplate = templates.find((t) => t.is_default) ?? null;

  const selectedValue =
    formData.landing_page_template == null || formData.landing_page_template === ""
      ? WORKSPACE_DEFAULT
      : String(formData.landing_page_template);

  const landingEnabled = formData.landing_page_enabled !== false;

  return (
    <EventFormSection
      title="Landing page"
      hint="Choose a landing page design. Event details and registration are filled in automatically after create."
      headerAction={
        workspaceId ? (
          <Link
            href={workspacePath(workspaceId, "/settings/landing-pages")}
            className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900"
          >
            Manage templates
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        ) : null
      }
    >
      <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50/80 px-4 py-3">
        <EventFormLabel
          htmlFor="landing-enabled-create"
          hint="Share a public registration page at /e/{event-id} after the event is created."
          className="mb-0"
        >
          Enable public landing page
        </EventFormLabel>
        <Switch
          id="landing-enabled-create"
          checked={landingEnabled}
          onCheckedChange={(v) => updateFormData({ landing_page_enabled: v })}
        />
      </div>

      {landingEnabled ? (
        <div className="space-y-2">
          <EventFormLabel hint="Workspace default is used when no template is selected. Draft templates remain usable.">
            Landing template
          </EventFormLabel>
          {isLoading ? (
            <InlineLoader />
          ) : templates.length === 0 ? (
            <p className="text-sm text-gray-500">
              No templates yet — a built-in layout is applied automatically.{" "}
              {workspaceId ? (
                <Link
                  href={workspacePath(workspaceId, "/settings/landing-pages")}
                  className="font-medium text-blue-600 hover:underline"
                >
                  Create a template
                </Link>
              ) : null}
            </p>
          ) : (
            <>
              <Select
                value={selectedValue}
                onValueChange={(v) =>
                  updateFormData({
                    landing_page_template:
                      v === WORKSPACE_DEFAULT ? null : v,
                  })
                }
              >
                <SelectTrigger className="h-9 bg-white text-sm">
                  <SelectValue placeholder="Select template" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={WORKSPACE_DEFAULT}>
                    Workspace default
                    {defaultTemplate ? ` — ${defaultTemplate.name}` : ""}
                  </SelectItem>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                      {t.is_default ? " (default)" : ""}
                      {t.status === "draft" ? " · Draft" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
        </div>
      ) : null}
    </EventFormSection>
  );
}
