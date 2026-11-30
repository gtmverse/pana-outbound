// @ts-nocheck
import { useState, useEffect, type FormEvent, type ReactElement } from "react";
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Loader2,
  ChevronsUpDown,
  Check,
} from "lucide-react";
import {
  getWorkspaceIcpConfig,
  patchWorkspaceIcpConfig,
} from "@/lib/eventsService";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { objectivesFromApi } from "@/lib/eventGoals";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

function listToLines(arr) {
  if (!Array.isArray(arr)) return "";
  return arr.filter(Boolean).join("\n");
}

function linesToList(s) {
  if (!s || !String(s).trim()) return [];
  return String(s)
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function numOrNull(s) {
  if (s === "" || s == null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function Field({ label, htmlFor, children, className }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label
        htmlFor={htmlFor}
        className="text-[13px] font-medium text-gray-800"
      >
        {label}
      </Label>
      {children}
    </div>
  );
}

function SectionCard({ title, children }) {
  return (
    <Card className="overflow-hidden border-gray-200/90 shadow-sm">
      <div className="border-b border-gray-100 bg-gray-50/60 px-5 py-3.5 sm:px-6">
        <h2 className="text-sm font-semibold tracking-tight text-gray-900">
          {title}
        </h2>
      </div>
      <div className="space-y-5 p-5 sm:p-6">{children}</div>
    </Card>
  );
}

function MultiSelectField({
  label,
  placeholder,
  options,
  selected,
  onChange,
  disabled,
}) {
  return (
    <Field label={label}>
      {selected.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((item) => (
            <Badge
              key={item}
              variant="secondary"
              className="gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-800"
            >
              {item}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onChange(selected.filter((x) => x !== item))}
                  className="ml-0.5 text-gray-400 hover:text-gray-700"
                  aria-label={`Remove ${item}`}
                >
                  ×
                </button>
              )}
            </Badge>
          ))}
        </div>
      )}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            className="h-10 w-full justify-between rounded-lg border-gray-200 bg-white font-normal text-gray-700 hover:bg-gray-50"
          >
            <span className="truncate text-left text-sm">
              {selected.length > 0
                ? `${selected.length} selected`
                : placeholder}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" side="bottom" className="w-[var(--radix-popover-trigger-width)] p-0">
          <div className="max-h-72 overflow-y-auto p-1">
            {options.length === 0 ? (
              <p className="px-3 py-2 text-sm text-gray-500">No options</p>
            ) : (
              options.map((option) => {
                const isSelected = selected.includes(option);
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() =>
                      onChange(
                        isSelected
                          ? selected.filter((x) => x !== option)
                          : [...selected, option],
                      )
                    }
                    className="flex w-full items-center justify-between rounded-md px-3 py-2 text-sm hover:bg-muted"
                  >
                    <span>{option}</span>
                    {isSelected && (
                      <Check className="h-4 w-4 text-primary" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </PopoverContent>
      </Popover>
    </Field>
  );
}

export default function IcpSettingsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const isAdmin = userData?.permissions?.is_workspace_admin === true;

  const { data, isLoading, mutate } = useSWR(
    workspaceId ? [`icp-config`, workspaceId] : null,
    () => getWorkspaceIcpConfig(workspaceId),
  );

  const { data: options } = useSWR("onboarding-options", () =>
    apiClient.getOnboardingOptions(),
  );

  const { data: objectivesRaw } = useSWR(
    workspaceId ? `/v1/${workspaceId}/event-objectives/` : null,
    (url) => apiClient.fetch(url),
  );

  const targetRoles = options?.target_roles ?? [];
  const regions = options?.target_regions ?? [];
  const eventObjectives = objectivesFromApi(objectivesRaw).map((o) => o.name);

  const [saving, setSaving] = useState(false);
  const [primaryIndustry, setPrimaryIndustry] = useState("");
  const [targetJobTitles, setTargetJobTitles] = useState([]);
  const [targetVerticals, setTargetVerticals] = useState("");
  const [preferredRegions, setPreferredRegions] = useState([]);
  const [preferredCategories, setPreferredCategories] = useState([]);
  const [boothTiers, setBoothTiers] = useState("");
  const [companySizeMin, setCompanySizeMin] = useState("");
  const [companySizeMax, setCompanySizeMax] = useState("");
  const [annualBudget, setAnnualBudget] = useState("");
  const [perEventCeiling, setPerEventCeiling] = useState("");
  const [expectedRevenuePerLead, setExpectedRevenuePerLead] = useState("");
  const [leadVolumeYear, setLeadVolumeYear] = useState("");
  const [demoBookingYear, setDemoBookingYear] = useState("");
  const [attendGlobal, setAttendGlobal] = useState(false);

  useEffect(() => {
    if (!data) return;
    setPrimaryIndustry(data.primary_industry ?? "");
    setTargetJobTitles(data.target_job_titles ?? []);
    setTargetVerticals(listToLines(data.target_industry_verticals));
    setPreferredRegions(data.preferred_regions ?? []);
    setPreferredCategories(data.preferred_event_categories ?? []);
    setBoothTiers(listToLines(data.acceptable_booth_tiers));
    const csr = data.company_size_range || {};
    setCompanySizeMin(csr.min != null ? String(csr.min) : "");
    setCompanySizeMax(csr.max != null ? String(csr.max) : "");
    setAnnualBudget(
      data.annual_event_budget != null ? String(data.annual_event_budget) : "",
    );
    setPerEventCeiling(
      data.per_event_budget_ceiling != null
        ? String(data.per_event_budget_ceiling)
        : "",
    );
    setExpectedRevenuePerLead(
      data.expected_revenue_per_lead != null
        ? String(data.expected_revenue_per_lead)
        : "",
    );
    setLeadVolumeYear(
      data.lead_volume_target_year != null
        ? String(data.lead_volume_target_year)
        : "",
    );
    setDemoBookingYear(
      data.demo_booking_target_year != null
        ? String(data.demo_booking_target_year)
        : "",
    );
    setAttendGlobal(Boolean(data.attend_global_flagships));
  }, [data]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!workspaceId || !isAdmin) return;

    const company_size_range = {};
    const min = numOrNull(companySizeMin);
    const max = numOrNull(companySizeMax);
    if (min != null) company_size_range.min = min;
    if (max != null) company_size_range.max = max;

    const payload = {
      primary_industry: primaryIndustry.trim(),
      target_job_titles: targetJobTitles,
      target_industry_verticals: linesToList(targetVerticals),
      preferred_regions: preferredRegions,
      preferred_event_categories: preferredCategories,
      acceptable_booth_tiers: linesToList(boothTiers),
      company_size_range,
      annual_event_budget: numOrNull(annualBudget),
      per_event_budget_ceiling: numOrNull(perEventCeiling),
      expected_revenue_per_lead: numOrNull(expectedRevenuePerLead),
      lead_volume_target_year:
        leadVolumeYear.trim() === ""
          ? null
          : parseInt(leadVolumeYear, 10) || null,
      demo_booking_target_year:
        demoBookingYear.trim() === ""
          ? null
          : parseInt(demoBookingYear, 10) || null,
      attend_global_flagships: attendGlobal,
    };

    setSaving(true);
    try {
      await patchWorkspaceIcpConfig(workspaceId, payload);
      toast.success("ICP settings saved");
      await mutate();
    } catch (err) {
      toast.error(err?.message || "Could not save ICP settings");
    } finally {
      setSaving(false);
    }
  };

  if (!workspaceId) {
    return (
      <SettingsLayout activeSection="/settings/icp">
        <p className="p-6 text-gray-500">Loading workspace…</p>
      </SettingsLayout>
    );
  }

  return (
    <SettingsLayout activeSection="/settings/icp">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-6 pb-24 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
              Ideal customer profile
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-gray-600">
              Define who you sell to and which events fit. Discover uses this
              ICP to score and recommend external B2B events.
            </p>
          </div>
          {isAdmin && !isLoading ? (
            <Button
              type="submit"
              form="icp-settings-form"
              disabled={saving}
              className="hidden shrink-0 rounded-lg bg-primary font-medium text-primary-foreground hover:bg-primary/90 sm:inline-flex"
            >
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save ICP"
              )}
            </Button>
          ) : null}
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-8 text-gray-500">
            <Loader2 className="h-5 w-5 animate-spin" />
            Loading ICP…
          </div>
        ) : (
          <form
            id="icp-settings-form"
            onSubmit={handleSubmit}
            className="space-y-5"
          >
            {!isAdmin ? (
              <p className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Only workspace admins can edit ICP. You can view the current
                values below.
              </p>
            ) : null}

            <SectionCard title="Audience">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <Field
                  label="Primary industry focus"
                  htmlFor="primary_industry"
                >
                  <Input
                    id="primary_industry"
                    value={primaryIndustry}
                    onChange={(e) => setPrimaryIndustry(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="e.g. B2B SaaS"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </Field>

                <MultiSelectField
                  label="Target job titles"
                  placeholder="Select target roles"
                  options={targetRoles}
                  selected={targetJobTitles}
                  onChange={setTargetJobTitles}
                  disabled={!isAdmin}
                />

                <Field
                  label="Target industry verticals"
                  htmlFor="target_verticals"
                  className="md:col-span-2"
                >
                  <Textarea
                    id="target_verticals"
                    value={targetVerticals}
                    onChange={(e) => setTargetVerticals(e.target.value)}
                    disabled={!isAdmin}
                    rows={3}
                    placeholder={"FinTech\nCybersecurity\nHealthcare"}
                    className="min-h-[88px] rounded-lg border-gray-200"
                  />
                </Field>

                <Field
                  label="Company size (min employees)"
                  htmlFor="company_min"
                >
                  <Input
                    id="company_min"
                    type="number"
                    min={0}
                    value={companySizeMin}
                    onChange={(e) => setCompanySizeMin(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="50"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </Field>

                <Field
                  label="Company size (max employees)"
                  htmlFor="company_max"
                >
                  <Input
                    id="company_max"
                    type="number"
                    min={0}
                    value={companySizeMax}
                    onChange={(e) => setCompanySizeMax(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="500"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </Field>
              </div>
            </SectionCard>

            <SectionCard title="Events & regions">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <MultiSelectField
                  label="Preferred regions"
                  placeholder="Select regions"
                  options={regions}
                  selected={preferredRegions}
                  onChange={setPreferredRegions}
                  disabled={!isAdmin}
                />

                <MultiSelectField
                  label="Preferred event objectives"
                  placeholder="Select objectives"
                  options={eventObjectives}
                  selected={preferredCategories}
                  onChange={setPreferredCategories}
                  disabled={!isAdmin}
                />

                <Field
                  label="Acceptable booth tiers"
                  htmlFor="booth_tiers"
                  className="md:col-span-2"
                >
                  <Textarea
                    id="booth_tiers"
                    value={boothTiers}
                    onChange={(e) => setBoothTiers(e.target.value)}
                    disabled={!isAdmin}
                    rows={2}
                    placeholder="e.g. Standard, Premium"
                    className="min-h-[72px] rounded-lg border-gray-200"
                  />
                </Field>

                <div className="md:col-span-2">
                  <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-gray-50/50 px-4 py-3.5 transition-colors hover:bg-gray-50">
                    <Checkbox
                      id="flagships"
                      checked={attendGlobal}
                      onCheckedChange={(v) => setAttendGlobal(v === true)}
                      disabled={!isAdmin}
                    />
                    <span className="text-sm font-medium text-gray-900">
                      Include major global flagship events
                    </span>
                  </label>
                </div>
              </div>
            </SectionCard>

            <SectionCard title="Budget & targets">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <Field label="Annual event budget" htmlFor="annual_budget">
                  <Input
                    id="annual_budget"
                    type="number"
                    step="0.01"
                    min={0}
                    value={annualBudget}
                    onChange={(e) => setAnnualBudget(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="0"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </Field>
                <Field label="Per-event budget ceiling" htmlFor="per_event">
                  <Input
                    id="per_event"
                    type="number"
                    step="0.01"
                    min={0}
                    value={perEventCeiling}
                    onChange={(e) => setPerEventCeiling(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="0"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </Field>
                <Field
                  label="Expected revenue per lead"
                  htmlFor="rev_per_lead"
                >
                  <Input
                    id="rev_per_lead"
                    type="number"
                    step="0.01"
                    min={0}
                    value={expectedRevenuePerLead}
                    onChange={(e) => setExpectedRevenuePerLead(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="0"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </Field>
                <Field label="Lead volume target (year)" htmlFor="lead_vol">
                  <Input
                    id="lead_vol"
                    type="number"
                    min={0}
                    value={leadVolumeYear}
                    onChange={(e) => setLeadVolumeYear(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="0"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </Field>
                <Field label="Demo booking target (year)" htmlFor="demo_vol">
                  <Input
                    id="demo_vol"
                    type="number"
                    min={0}
                    value={demoBookingYear}
                    onChange={(e) => setDemoBookingYear(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="0"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </Field>
              </div>
            </SectionCard>

            {isAdmin ? (
              <div className="sticky bottom-0 z-10 -mx-6 border-t border-gray-200 bg-white/95 px-6 py-3 backdrop-blur sm:-mx-8 sm:px-8">
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-primary font-medium text-primary-foreground hover:bg-primary/90"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Saving…
                      </>
                    ) : (
                      "Save ICP"
                    )}
                  </Button>
                </div>
              </div>
            ) : null}
          </form>
        )}
      </div>
    </SettingsLayout>
  );
}

IcpSettingsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
