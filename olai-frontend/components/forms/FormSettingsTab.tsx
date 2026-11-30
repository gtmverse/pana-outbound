// @ts-nocheck
import useSWR from "swr";
import { listEvents } from "@/lib/eventsService";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FormSettings } from "./field-types";

interface FormSettingsTabProps {
  workspaceId: string;
  formModule: string;
  settings: FormSettings;
  onChange: (patch: Partial<FormSettings>) => void;
}

function normalizeEventsList(data: unknown) {
  if (Array.isArray(data)) return data;
  if (data?.results && Array.isArray(data.results)) return data.results;
  return [];
}

export default function FormSettingsTab({
  workspaceId,
  formModule,
  settings,
  onChange,
}: FormSettingsTabProps) {
  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    workspaceId ? ["form-settings-events", workspaceId] : null,
    () => listEvents(workspaceId, { segment: "active", page_size: 500 }),
  );
  const { statuses, defaultSlug, isLoading: statusesLoading } =
    useLeadStatuses(workspaceId);

  const events = normalizeEventsList(eventsData);
  const isLeadsModule = formModule === "leads";

  const eventValue = settings.default_event_id || "none";
  const statusValue = settings.default_lead_status || defaultSlug || "new";

  return (
    <div className="min-h-full bg-slate-50">
      <div className="max-w-3xl mx-auto w-full px-6 py-8 space-y-6">
        <header>
          <h2 className="text-lg font-semibold text-gray-900">Settings</h2>
          <p className="mt-1 text-sm text-gray-500">
            Lead defaults and submission behavior. Save with{" "}
            <strong className="font-medium text-gray-700">Save Draft</strong> in the toolbar.
          </p>
        </header>

        {!isLeadsModule ? (
          <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-lg px-4 py-3">
            Lead pipeline options apply when this form uses the{" "}
            <strong className="font-medium text-gray-800">Leads</strong> module.
          </p>
        ) : (
          <>
            <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-900">Lead pipeline</h3>
              </div>
              <div className="p-5 space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="default-event" className="text-sm text-gray-700">
                    Default event
                  </Label>
                  <Select
                    value={eventValue}
                    onValueChange={(v) =>
                      onChange({
                        default_event_id: v === "none" ? null : v,
                      })
                    }
                    disabled={eventsLoading}
                  >
                    <SelectTrigger id="default-event" className="h-10 text-sm text-gray-900 bg-white max-w-md">
                      <SelectValue placeholder="Select event" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {events.map((ev: { id: string; name?: string; title?: string }) => (
                        <SelectItem key={ev.id} value={ev.id}>
                          {ev.name || ev.title || ev.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-gray-400">
                    Used unless the share URL includes a different event.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="default-status" className="text-sm text-gray-700">
                    Default lead status
                  </Label>
                  <Select
                    value={statusValue}
                    onValueChange={(v) => onChange({ default_lead_status: v })}
                    disabled={statusesLoading}
                  >
                    <SelectTrigger id="default-status" className="h-10 text-sm text-gray-900 bg-white max-w-md">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      {statuses.map((s) => (
                        <SelectItem key={s.slug} value={s.slug}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-gray-400">
                    Applied when a submission becomes a lead.
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-gray-200 bg-white">
              <div className="flex items-center justify-between gap-4 p-5">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">
                    Auto-create lead on submit
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Convert each valid submission to a lead immediately.
                  </p>
                </div>
                <Switch
                  checked={Boolean(settings.auto_convert_to_lead)}
                  onCheckedChange={(checked) =>
                    onChange({ auto_convert_to_lead: Boolean(checked) })
                  }
                />
              </div>
            </section>
          </>
        )}

        <section className="rounded-xl border border-gray-200 bg-white">
          <div className="flex items-center justify-between gap-4 p-5">
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Confetti on submit</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Celebration animation on the public thank-you screen.
              </p>
            </div>
            <Switch
              checked={settings.confetti_enabled !== false}
              onCheckedChange={(checked) =>
                onChange({ confetti_enabled: Boolean(checked) })
              }
            />
          </div>
        </section>
      </div>
    </div>
  );
}
