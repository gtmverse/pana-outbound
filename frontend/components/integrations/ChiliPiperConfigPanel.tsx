import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { HiOutlinePlus, HiOutlineTrash, HiOutlineArrowTopRightOnSquare } from "react-icons/hi2";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { ChiliPiperSettingsActions } from "@/components/integrations/ChiliPiperSettingsActions";
import {
  chiliPiperClient,
  chiliPiperStatusKey,
  type ChiliPiperCalendarAssignment,
  type ChiliPiperConfig,
  type ChiliPiperFieldMapping,
  type ChiliPiperStaticMapping,
  type ChiliPiperTestResult,
} from "@/lib/integrations/chiliPiper";

type Props = {
  workspaceId: string;
  canManage: boolean;
  /** Pre-fills the live-test email. */
  currentUserEmail?: string;
};

const configKey = (workspaceId: string) => ["chili-piper-config", workspaceId];

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        {description ? <p className="mt-1 text-xs text-gray-500">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function errorList(error: unknown): string[] {
  const errors = (error as { details?: { errors?: unknown } })?.details?.errors;
  return Array.isArray(errors) ? (errors as string[]) : [];
}

export function ChiliPiperConfigPanel({ workspaceId, canManage, currentUserEmail }: Props) {
  const { data: status, mutate: mutateStatus } = useSWR(chiliPiperStatusKey(workspaceId), () =>
    chiliPiperClient.getStatus(workspaceId),
  );
  const connected = Boolean(status?.connected);
  const {
    data: config,
    mutate: mutateConfig,
    isLoading,
  } = useSWR(connected ? configKey(workspaceId) : null, () => chiliPiperClient.getConfig(workspaceId));

  const [calendar, setCalendar] = useState<ChiliPiperCalendarAssignment>("chili_piper_routing");
  const [fieldMappings, setFieldMappings] = useState<ChiliPiperFieldMapping[]>([]);
  const [staticMappings, setStaticMappings] = useState<ChiliPiperStaticMapping[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErrors, setSaveErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pendingRouter, setPendingRouter] = useState<string | null>(null);
  const [switchingRouter, setSwitchingRouter] = useState(false);
  const [testEmail, setTestEmail] = useState(currentUserEmail || "");
  const [testing, setTesting] = useState<"dry" | "live" | null>(null);
  const [testResult, setTestResult] = useState<ChiliPiperTestResult | null>(null);

  // Load the server state into the editable draft.
  const applyConfig = (c: ChiliPiperConfig) => {
    setCalendar(c.settings.calendar_assignment);
    setFieldMappings(c.settings.field_mappings);
    setStaticMappings(c.settings.static_mappings);
    setDirty(false);
  };

  useEffect(() => {
    if (config && !dirty) applyConfig(config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  useEffect(() => {
    if (currentUserEmail && !testEmail) setTestEmail(currentUserEmail);
  }, [currentUserEmail, testEmail]);

  const targets = config?.target_fields ?? [];
  const targetByRef = useMemo(() => new Map(targets.map((t) => [t.reference, t])), [targets]);
  const textTargets = targets.filter((t) => !t.select);
  const usedTargets = new Set([...fieldMappings, ...staticMappings].map((m) => m.target).filter(Boolean));
  const unmappedRequired = targets.filter((t) => t.required && !usedTargets.has(t.reference));
  const readOnly = !canManage;

  const edit = <T,>(setter: (fn: (prev: T[]) => T[]) => void, fn: (prev: T[]) => T[]) => {
    setter(fn);
    setDirty(true);
    setSaveErrors([]);
  };

  const handleRouterPick = (slug: string) => {
    if (!config || slug === config.saved_router_slug) {
      setPendingRouter(null);
      return;
    }
    setPendingRouter(slug);
  };

  const confirmRouterSwitch = async () => {
    if (!pendingRouter) return;
    setSwitchingRouter(true);
    try {
      const result = await chiliPiperClient.saveConfig(workspaceId, {
        default_router_slug: pendingRouter,
      });
      setWarnings(result.warnings || []);
      setSaveErrors([]);
      applyConfig(result);
      await mutateConfig(result, { revalidate: false });
      setPendingRouter(null);
      toast.success("Routing link saved — mappings reset to defaults");
    } catch (error: any) {
      setSaveErrors(errorList(error).length ? errorList(error) : [error?.message || "Could not change router"]);
    } finally {
      setSwitchingRouter(false);
    }
  };

  const handleSave = async () => {
    const incomplete =
      fieldMappings.some((m) => !m.source || !m.target) ||
      staticMappings.some((m) => !m.target || !String(m.value ?? "").trim());
    if (incomplete) {
      toast.error("Finish or remove the empty mapping rows first");
      return;
    }
    setSaving(true);
    try {
      const result = await chiliPiperClient.saveConfig(workspaceId, {
        calendar_assignment: calendar,
        field_mappings: fieldMappings,
        static_mappings: staticMappings,
      });
      setWarnings(result.warnings || []);
      setSaveErrors([]);
      applyConfig(result);
      await mutateConfig(result, { revalidate: false });
      toast.success("Chili Piper settings saved");
    } catch (error: any) {
      const errors = errorList(error);
      setSaveErrors(errors.length ? errors : [error?.message || "Could not save settings"]);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (live: boolean) => {
    if (live && !testEmail.trim()) {
      toast.error("Enter an email for the live test lead");
      return;
    }
    setTesting(live ? "live" : "dry");
    setTestResult(null);
    try {
      const result = await chiliPiperClient.testConfig(workspaceId, {
        live,
        email: live ? testEmail.trim() : undefined,
      });
      setTestResult(result);
      toast.success(live ? "Live test routed — no meeting was booked" : "Connection OK");
      await mutateStatus();
    } catch (error: any) {
      const missing = (error?.details?.missing_fields as { label: string }[] | undefined) ?? [];
      toast.error(
        missing.length
          ? `Map the required fields first: ${missing.map((m) => m.label).join(", ")}`
          : error?.message || "Test failed",
      );
    } finally {
      setTesting(null);
    }
  };

  const connectionSection = (
    <Section title="Connection">
      {canManage ? (
        <ChiliPiperSettingsActions
          workspaceId={workspaceId}
          onChanged={() => {
            void mutateStatus();
            void mutateConfig();
          }}
        />
      ) : (
        <p className="text-sm text-gray-600">
          {connected ? `Connected · key •••• ${status?.key_last4}` : "Not connected"}
        </p>
      )}
    </Section>
  );

  if (!status) {
    return <p className="text-sm text-gray-500">Loading…</p>;
  }

  if (!connected) {
    return (
      <div className="space-y-4">
        {connectionSection}
        <p className="text-sm text-gray-500">
          Connect Chili Piper with an API key to configure routing and field mappings.
        </p>
      </div>
    );
  }

  if (isLoading || !config) {
    return (
      <div className="space-y-4">
        {connectionSection}
        <p className="text-sm text-gray-500">Loading settings…</p>
      </div>
    );
  }

  const leadOwnerOption = config.calendar_assignment_options.find((o) => o.value === "lead_owner");

  return (
    <div className="space-y-4 pb-10">
      {connectionSection}

      {/* Routing link */}
      <Section title="Routing link">
        {config.routers.length === 0 ? (
          <p className="text-sm text-gray-500">
            No Concierge routers yet — create one in Chili Piper, then click <strong>Refresh routers</strong>.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="max-w-md">
              <Select
                value={pendingRouter ?? config.saved_router_slug ?? ""}
                onValueChange={handleRouterPick}
                disabled={readOnly}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose a router" />
                </SelectTrigger>
                <SelectContent>
                  {config.routers.map((r) => (
                    <SelectItem key={r.slug} value={r.slug}>
                      {r.name}
                      {r.accepts_routing ? "" : " (inactive)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {pendingRouter ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                <span className="mr-auto">
                  Switching to <strong>{config.routers.find((r) => r.slug === pendingRouter)?.name}</strong>{" "}
                  resets field mappings to the defaults for that router.
                </span>
                <Button size="sm" variant="outline" onClick={() => setPendingRouter(null)} disabled={switchingRouter}>
                  Cancel
                </Button>
                <Button size="sm" onClick={() => void confirmRouterSwitch()} disabled={switchingRouter}>
                  {switchingRouter ? "Switching…" : "Switch and reset"}
                </Button>
              </div>
            ) : null}
            {config.router?.has_form_fields && !pendingRouter && config.fields_not_on_router.length > 0 ? (
              <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                This router only collects{" "}
                {targets.map((t) => t.label).join(", ")}. Add{" "}
                {config.fields_not_on_router.map((f) => f.label).join(", ")} to the router in Chili Piper
                to send them.
              </p>
            ) : null}
            {config.router && !config.router.has_form_fields ? (
              <p className="text-xs text-gray-500">
                This router uses a third-party form, so mappings target all Chili Piper data fields.
              </p>
            ) : null}
          </div>
        )}
      </Section>

      {/* Calendar assignment */}
      <Section title="Calendar assignment">
        <div className="space-y-2">
          {config.calendar_assignment_options.map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5",
                calendar === option.value ? "border-primary bg-primary/5" : "border-gray-200",
                readOnly && "cursor-default opacity-80",
              )}
            >
              <input
                type="radio"
                name="cp-calendar"
                className="mt-1"
                checked={calendar === option.value}
                disabled={readOnly}
                onChange={() => {
                  setCalendar(option.value);
                  setDirty(true);
                }}
              />
              <span>
                <span className="block text-sm font-medium text-gray-900">{option.label}</span>
                {option.value === "lead_owner" ? (
                  <span className="block text-xs text-gray-500">
                    Matched by email · needs the user.read permission
                  </span>
                ) : null}
              </span>
            </label>
          ))}
        </div>
        {leadOwnerOption && config.user_lookup_error ? (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {config.user_lookup_error}
          </p>
        ) : null}
      </Section>

      {/* Field mappings */}
      <Section title="Field mappings">
        {unmappedRequired.length > 0 ? (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            Required by Chili Piper but not mapped: {unmappedRequired.map((t) => t.label).join(", ")}.
            Bookings will ask for these each time.
          </div>
        ) : null}
        {config.options_missing ? (
          <p className="mb-3 text-xs text-amber-700">
            Some dropdown fields have no options loaded yet — use Refresh routers.
          </p>
        ) : null}

        <div className="space-y-2">
          <div className="hidden grid-cols-[1fr_auto_1fr_auto] gap-2 px-1 text-xs font-medium uppercase tracking-wide text-gray-400 sm:grid">
            <span>Pana Outbound field</span>
            <span />
            <span>Chili Piper field</span>
            <span className="w-8" />
          </div>
          {fieldMappings.map((row, index) => {
            const target = targetByRef.get(row.target);
            return (
              <div key={index} className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-2">
                <Select
                  value={row.source}
                  disabled={readOnly}
                  onValueChange={(source) =>
                    edit(setFieldMappings, (prev) => prev.map((m, i) => (i === index ? { ...m, source } : m)))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose field" />
                  </SelectTrigger>
                  <SelectContent>
                    {config.source_fields.map((s) => (
                      <SelectItem key={s.key} value={s.key}>
                        {s.label}
                        {s.kind === "custom" ? " (custom)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-gray-400">→</span>
                <Select
                  value={row.target}
                  disabled={readOnly}
                  onValueChange={(t) =>
                    edit(setFieldMappings, (prev) => prev.map((m, i) => (i === index ? { ...m, target: t } : m)))
                  }
                >
                  <SelectTrigger className={cn(target?.required && "border-gray-400")}>
                    <SelectValue placeholder="Choose field" />
                  </SelectTrigger>
                  <SelectContent>
                    {textTargets.map((t) => (
                      <SelectItem
                        key={t.reference}
                        value={t.reference}
                        disabled={usedTargets.has(t.reference) && t.reference !== row.target}
                      >
                        {t.label}
                        {t.required ? " *" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {readOnly ? (
                  <span className="w-8" />
                ) : (
                  <button
                    type="button"
                    aria-label="Remove mapping"
                    onClick={() => edit(setFieldMappings, (prev) => prev.filter((_, i) => i !== index))}
                    className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <HiOutlineTrash className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
          {fieldMappings.length === 0 ? <p className="text-sm text-gray-500">No field mappings.</p> : null}
        </div>
        {readOnly ? null : (
          <Button
            size="sm"
            variant="outline"
            className="mt-3 gap-1.5 border-gray-200"
            onClick={() => edit(setFieldMappings, (prev) => [...prev, { source: "", target: "" }])}
          >
            <HiOutlinePlus className="h-4 w-4" />
            Add mapping
          </Button>
        )}
      </Section>

      {/* Static mappings */}
      <Section title="Static mappings" description="Fixed values sent with every lead.">
        <div className="space-y-2">
          {staticMappings.map((row, index) => {
            const target = targetByRef.get(row.target);
            return (
              <div key={index} className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-2">
                <Select
                  value={row.target}
                  disabled={readOnly}
                  onValueChange={(t) =>
                    edit(setStaticMappings, (prev) =>
                      prev.map((m, i) => (i === index ? { target: t, value: "" } : m)),
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chili Piper field" />
                  </SelectTrigger>
                  <SelectContent>
                    {targets.map((t) => (
                      <SelectItem
                        key={t.reference}
                        value={t.reference}
                        disabled={usedTargets.has(t.reference) && t.reference !== row.target}
                      >
                        {t.label}
                        {t.required ? " *" : ""}
                        {t.select ? " (dropdown)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-gray-400">=</span>
                {target?.select && target.options.length > 0 ? (
                  <Select
                    value={row.value}
                    disabled={readOnly}
                    onValueChange={(value) =>
                      edit(setStaticMappings, (prev) => prev.map((m, i) => (i === index ? { ...m, value } : m)))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose option" />
                    </SelectTrigger>
                    <SelectContent>
                      {target.options.map((o) => (
                        <SelectItem key={o} value={o}>
                          {o}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    value={row.value}
                    disabled={readOnly || (target?.select && target.options.length === 0)}
                    placeholder={target?.select ? "Refresh routers to load options" : "Value"}
                    maxLength={255}
                    onChange={(e) =>
                      edit(setStaticMappings, (prev) =>
                        prev.map((m, i) => (i === index ? { ...m, value: e.target.value } : m)),
                      )
                    }
                  />
                )}
                {readOnly ? (
                  <span className="w-8" />
                ) : (
                  <button
                    type="button"
                    aria-label="Remove static mapping"
                    onClick={() => edit(setStaticMappings, (prev) => prev.filter((_, i) => i !== index))}
                    className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <HiOutlineTrash className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
          {staticMappings.length === 0 ? <p className="text-sm text-gray-500">No static mappings.</p> : null}
        </div>
        {readOnly ? null : (
          <Button
            size="sm"
            variant="outline"
            className="mt-3 gap-1.5 border-gray-200"
            onClick={() => edit(setStaticMappings, (prev) => [...prev, { target: "", value: "" }])}
          >
            <HiOutlinePlus className="h-4 w-4" />
            Add static value
          </Button>
        )}
      </Section>

      {saveErrors.length > 0 ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {saveErrors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      ) : null}
      {warnings.length > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      ) : null}

      {canManage ? (
        <div className="flex items-center justify-end gap-2">
          {dirty ? (
            <Button variant="outline" onClick={() => config && applyConfig(config)} disabled={saving}>
              Discard changes
            </Button>
          ) : null}
          <Button onClick={() => void handleSave()} disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save settings"}
          </Button>
        </div>
      ) : null}

      {/* Test integration */}
      {canManage ? (
        <Section title="Test integration">
          <div className="flex flex-wrap items-end gap-2">
            <Button variant="outline" onClick={() => void handleTest(false)} disabled={testing !== null || dirty}>
              {testing === "dry" ? "Checking…" : "Check connection"}
            </Button>
            {config.saved_router_slug ? (
            <div
              className="ml-auto flex items-end gap-2"
              title="Routes a test lead and returns its booking link. The router's CRM actions run; no meeting is booked."
            >
              <div>
                <Label htmlFor="cp-test-email" className="text-xs">
                  Live test lead email
                </Label>
                <Input
                  id="cp-test-email"
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  className="mt-1 w-64"
                />
              </div>
              <Button onClick={() => void handleTest(true)} disabled={testing !== null || dirty}>
                {testing === "live" ? "Routing…" : "Send live test"}
              </Button>
            </div>
            ) : null}
          </div>
          {dirty ? <p className="mt-2 text-xs text-gray-500">Save your changes before testing.</p> : null}

          {testResult ? (
            <div className="mt-4 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm">
              <p className="text-green-700">✓ Chili Piper responded — the API key works.</p>
              <div>
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500">
                  Fields sent for a test lead
                </p>
                {Object.keys(testResult.form).length === 0 ? (
                  <p className="text-gray-500">None</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <tbody>
                      {Object.entries(testResult.form).map(([ref, value]) => (
                        <tr key={ref} className="border-t border-gray-200">
                          <td className="py-1 pr-3 text-gray-700">{targetByRef.get(ref)?.label || ref}</td>
                          <td className="py-1 font-mono text-gray-500">{ref}</td>
                          <td className="py-1 text-gray-900">{value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              {testResult.missing_required.length > 0 ? (
                <p className="text-red-700">
                  Missing required: {testResult.missing_required.map((m) => m.label).join(", ")}
                </p>
              ) : null}
              {testResult.assignment.mode === "lead_owner" ? (
                <p className="text-gray-700">Calendar assignment: {testResult.assignment.note}</p>
              ) : null}
              {testResult.live ? (
                <p className="flex items-center gap-2">
                  <span className="text-gray-700">Booking link:</span>
                  <a
                    href={testResult.live.routing_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 truncate text-primary hover:underline"
                  >
                    {testResult.live.routing_link}
                    <HiOutlineArrowTopRightOnSquare className="h-3.5 w-3.5 shrink-0" />
                  </a>
                </p>
              ) : null}
            </div>
          ) : null}
        </Section>
      ) : null}
    </div>
  );
}
