// event-management/frontend/components/events/icp-settings-popup.tsx
import { useState, useEffect, type FormEvent } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Loader2, ChevronsUpDown, Check } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  getWorkspaceIcpConfig,
  patchWorkspaceIcpConfig,
} from "@/lib/eventsService";
import apiClient from "@/lib/apiClient";
import { objectivesFromApi } from "@/lib/eventGoals";

function listToLines(arr: any) {
  if (!Array.isArray(arr)) return "";
  return arr.filter(Boolean).join("\n");
}

function linesToList(s: string) {
  if (!s || !String(s).trim()) return [];
  return String(s)
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function numOrNull(s: string) {
  if (s === "" || s == null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Popovers portal outside the dialog; don't treat their clicks as dismiss. */
function isNestedPickerTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("[data-radix-popper-content-wrapper]") ||
      target.closest("[data-radix-select-content]") ||
      target.closest("[data-radix-popover-content]"),
  );
}

interface IcpSettingsPopupProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId?: string;
}

export default function IcpSettingsPopup({
  open,
  onOpenChange,
  workspaceId,
}: IcpSettingsPopupProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const isAdmin = userData?.permissions?.is_workspace_admin === true;

  const { data, isLoading, mutate } = useSWR(
    workspaceId && open ? [`icp-config`, workspaceId] : null,
    () => getWorkspaceIcpConfig(workspaceId),
  );

  const { data: options } = useSWR(
    open ? "onboarding-options" : null,
    () => apiClient.getOnboardingOptions()
  );

  const { data: objectivesRaw } = useSWR(
    workspaceId && open ? `/v1/${workspaceId}/event-objectives/` : null,
    (url) => apiClient.fetch(url),
  );

  const targetRoles = options?.target_roles ?? [];
  const regions = options?.target_regions ?? [];
  const eventObjectives =
    objectivesFromApi(objectivesRaw).map((objective) => objective.name) ?? [];

  const [saving, setSaving] = useState(false);
  const [primaryIndustry, setPrimaryIndustry] = useState("");
  const [targetJobTitles, setTargetJobTitles] = useState<string[]>([]);
  const [targetVerticals, setTargetVerticals] = useState("");
  const [preferredRegions, setPreferredRegions] = useState<string[]>([]);
  const [preferredCategories, setPreferredCategories] = useState<string[]>([]);
  const [boothTiers, setBoothTiers] = useState("");
  const [companySizeMin, setCompanySizeMin] = useState("");
  const [companySizeMax, setCompanySizeMax] = useState("");
  const [annualBudget, setAnnualBudget] = useState("");
  const [perEventCeiling, setPerEventCeiling] = useState("");
  const [expectedRevenuePerLead, setExpectedRevenuePerLead] = useState("");
  const [leadVolumeYear, setLeadVolumeYear] = useState("");
  const [demoBookingYear, setDemoBookingYear] = useState("");
  const [attendGlobal, setAttendGlobal] = useState(false);
  const [pastPerformanceJson, setPastPerformanceJson] = useState("{}");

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
    try {
      setPastPerformanceJson(
        JSON.stringify(data.past_performance || {}, null, 2),
      );
    } catch {
      setPastPerformanceJson("{}");
    }
  }, [data]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!workspaceId || !isAdmin) return;

    let past_performance = {};
    try {
      past_performance = pastPerformanceJson.trim()
        ? JSON.parse(pastPerformanceJson)
        : {};
      if (past_performance === null || typeof past_performance !== "object") {
        throw new Error("Must be a JSON object");
      }
    } catch {
      toast.error("Past performance must be valid JSON (object).");
      return;
    }

    const company_size_range: { min?: number; max?: number } = {};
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
      past_performance,
    };

    setSaving(true);
    try {
      await patchWorkspaceIcpConfig(workspaceId, payload);
      toast.success("ICP settings saved");
      await mutate();
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Could not save ICP settings");
    } finally {
      setSaving(false);
    }
  };

  if (!workspaceId) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90vh] min-h-0 w-[90vw] max-w-3xl flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-3xl"
        onInteractOutside={(event) => {
          if (isNestedPickerTarget(event.target)) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          if (isNestedPickerTarget(event.target)) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader className="shrink-0 space-y-0 border-b border-gray-100 px-6 py-4 text-left">
          <DialogTitle className="text-xl font-semibold text-gray-900">
            ICP Settings
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm text-gray-500">
            Ideal Customer Profile for AI-powered event discovery
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center px-6 py-12">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            <span className="ml-2 text-gray-500">Loading ICP…</span>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-6 py-5">
                {!isAdmin ? (
                  <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-md px-3 py-2">
                    Only workspace admins can edit ICP. You can view the current
                    values below.
                  </p>
                ) : null}

                {/* Audience Card */}
                <Card className="p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-gray-900">Audience</h2>
                  <div className="space-y-2">
                    <Label htmlFor="primary_industry">Primary industry focus</Label>
                    <Input
                      id="primary_industry"
                      value={primaryIndustry}
                      onChange={(e) => setPrimaryIndustry(e.target.value)}
                      disabled={!isAdmin}
                      placeholder="e.g. B2B SaaS"
                    />
                  </div>

                  {/* Target Job Titles with Multi-select */}
                  <div className="flex flex-col space-y-4">
                    <Label>Target job titles</Label>

                    {targetJobTitles.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {targetJobTitles.map((role) => (
                          <Badge
                            key={role}
                            variant="secondary"
                            className="flex items-center gap-1 px-3 py-1"
                          >
                            {role}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  setTargetJobTitles((prev) =>
                                    prev.filter((r) => r !== role)
                                  )
                                }
                                className="ml-1 text-xs"
                              >
                                ×
                              </button>
                            )}
                          </Badge>
                        ))}
                      </div>
                    )}

                    <Popover modal={false}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!isAdmin}
                          className="w-fit justify-between"
                        >
                          Select target roles
                          <ChevronsUpDown className="ml-2 h-4 w-4 opacity-50" />
                        </Button>
                      </PopoverTrigger>

                      <PopoverContent align="start" side="bottom" className="z-[9999] w-[250px] p-0">
                        <div className="max-h-72 overflow-y-auto p-1">
                          {targetRoles.length === 0 ? (
                            <p className="px-3 py-2 text-sm text-muted-foreground">
                              No roles available
                            </p>
                          ) : (
                            targetRoles.map((role: string) => {
                              const selected = targetJobTitles.includes(role);
                              return (
                                <button
                                  key={role}
                                  type="button"
                                  onClick={() => {
                                    setTargetJobTitles((prev) =>
                                      selected
                                        ? prev.filter((r) => r !== role)
                                        : [...prev, role]
                                    );
                                  }}
                                  className="flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm hover:bg-muted"
                                >
                                  <span>{role}</span>
                                  {selected && <Check className="h-4 w-4 text-primary" />}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="target_verticals">
                      Target industry verticals
                    </Label>
                    <Textarea
                      id="target_verticals"
                      value={targetVerticals}
                      onChange={(e) => setTargetVerticals(e.target.value)}
                      disabled={!isAdmin}
                      rows={2}
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="company_min">Company size (min employees)</Label>
                      <Input
                        id="company_min"
                        type="number"
                        min={0}
                        value={companySizeMin}
                        onChange={(e) => setCompanySizeMin(e.target.value)}
                        disabled={!isAdmin}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="company_max">Company size (max employees)</Label>
                      <Input
                        id="company_max"
                        type="number"
                        min={0}
                        value={companySizeMax}
                        onChange={(e) => setCompanySizeMax(e.target.value)}
                        disabled={!isAdmin}
                      />
                    </div>
                  </div>
                </Card>

                {/* Events & regions Card */}
                <Card className="p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-gray-900">
                    Events & regions
                  </h2>

                  {/* Preferred Regions with Multi-select */}
                  <div className="flex flex-col space-y-4">
                    <Label htmlFor="regions">Preferred regions</Label>
                    {preferredRegions.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {preferredRegions.map((region) => (
                          <Badge
                            key={region}
                            variant="secondary"
                            className="flex items-center gap-1 px-3 py-1"
                          >
                            {region}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreferredRegions((prev) =>
                                    prev.filter((r) => r !== region)
                                  )
                                }
                                className="ml-1 text-xs"
                              >
                                ×
                              </button>
                            )}
                          </Badge>
                        ))}
                      </div>
                    )}
                    <Popover modal={false}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!isAdmin}
                          className="w-fit justify-between"
                        >
                          Select regions
                          <ChevronsUpDown className="ml-2 h-4 w-4 opacity-50" />
                        </Button>
                      </PopoverTrigger>

                      <PopoverContent align="start" side="bottom" className="z-[9999] w-[220px] p-0">
                        <div className="max-h-72 overflow-y-auto p-1">
                          {regions.length === 0 ? (
                            <p className="px-3 py-2 text-sm text-muted-foreground">
                              No regions available
                            </p>
                          ) : (
                            regions.map((region: string) => {
                              const selected = preferredRegions.includes(region);
                              return (
                                <button
                                  key={region}
                                  type="button"
                                  onClick={() => {
                                    setPreferredRegions((prev) =>
                                      selected
                                        ? prev.filter((r) => r !== region)
                                        : [...prev, region]
                                    );
                                  }}
                                  className="flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm hover:bg-muted"
                                >
                                  <span>{region}</span>
                                  {selected && <Check className="h-4 w-4 text-primary" />}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* Preferred Categories with Multi-select */}
                  <div className="flex flex-col space-y-4">
                    <Label htmlFor="categories">Preferred event objectives</Label>
                    {preferredCategories.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {preferredCategories.map((category) => (
                          <Badge
                            key={category}
                            variant="secondary"
                            className="flex items-center gap-1 px-3 py-1"
                          >
                            {category}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreferredCategories((prev) =>
                                    prev.filter((c) => c !== category)
                                  )
                                }
                                className="ml-1 text-xs"
                              >
                                ×
                              </button>
                            )}
                          </Badge>
                        ))}
                      </div>
                    )}
                    <Popover modal={false}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!isAdmin}
                          className="w-fit justify-between"
                        >
                          Select objectives
                          <ChevronsUpDown className="ml-2 h-4 w-4 opacity-50" />
                        </Button>
                      </PopoverTrigger>

                      <PopoverContent align="start" side="bottom" className="z-[9999] w-[250px] p-0">
                        <div className="max-h-72 overflow-y-auto p-1">
                          {eventObjectives.length === 0 ? (
                            <p className="px-3 py-2 text-sm text-muted-foreground">
                              No objectives available
                            </p>
                          ) : (
                            eventObjectives.map((objective: string) => {
                              const selected = preferredCategories.includes(objective);
                              return (
                                <button
                                  key={objective}
                                  type="button"
                                  onClick={() => {
                                    setPreferredCategories((prev) =>
                                      selected
                                        ? prev.filter((c) => c !== objective)
                                        : [...prev, objective]
                                    );
                                  }}
                                  className="flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm hover:bg-muted"
                                >
                                  <span>{objective}</span>
                                  {selected && <Check className="h-4 w-4 text-primary" />}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="booth_tiers">Acceptable booth tiers</Label>
                    <Textarea
                      id="booth_tiers"
                      value={boothTiers}
                      onChange={(e) => setBoothTiers(e.target.value)}
                      disabled={!isAdmin}
                      rows={2}
                      placeholder="e.g. Standard, Premium"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="flagships"
                      checked={attendGlobal}
                      onCheckedChange={(v) => setAttendGlobal(v === true)}
                      disabled={!isAdmin}
                    />
                    <Label htmlFor="flagships" className="font-normal cursor-pointer">
                      Include major global flagship events
                    </Label>
                  </div>
                </Card>

                {/* Budget & targets Card */}
                <Card className="p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-gray-900">
                    Budget & targets
                  </h2>
                  <p className="text-xs text-gray-500">
                    Amounts use your workspace currency (see General settings).
                  </p>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="annual_budget">Annual event budget</Label>
                      <Input
                        id="annual_budget"
                        type="number"
                        step="0.01"
                        min={0}
                        value={annualBudget}
                        onChange={(e) => setAnnualBudget(e.target.value)}
                        disabled={!isAdmin}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="per_event">Per-event budget ceiling</Label>
                      <Input
                        id="per_event"
                        type="number"
                        step="0.01"
                        min={0}
                        value={perEventCeiling}
                        onChange={(e) => setPerEventCeiling(e.target.value)}
                        disabled={!isAdmin}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="rev_per_lead">Expected revenue per lead</Label>
                    <Input
                      id="rev_per_lead"
                      type="number"
                      step="0.01"
                      min={0}
                      value={expectedRevenuePerLead}
                      onChange={(e) => setExpectedRevenuePerLead(e.target.value)}
                      disabled={!isAdmin}
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="lead_vol">Lead volume target (year)</Label>
                      <Input
                        id="lead_vol"
                        type="number"
                        min={0}
                        value={leadVolumeYear}
                        onChange={(e) => setLeadVolumeYear(e.target.value)}
                        disabled={!isAdmin}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="demo_vol">Demo booking target (year)</Label>
                      <Input
                        id="demo_vol"
                        type="number"
                        min={0}
                        value={demoBookingYear}
                        onChange={(e) => setDemoBookingYear(e.target.value)}
                        disabled={!isAdmin}
                      />
                    </div>
                  </div>
                </Card>

                {/* Past performance Card */}
                <Card className="p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-gray-900">
                    Past performance (optional)
                  </h2>
                  <p className="text-xs text-gray-500">
                    JSON object for internal hints (e.g. best categories). Leave{" "}
                    <code className="bg-gray-100 px-1 rounded">{}</code> if unsure.
                  </p>
                  <Textarea
                    value={pastPerformanceJson}
                    onChange={(e) => setPastPerformanceJson(e.target.value)}
                    disabled={!isAdmin}
                    rows={6}
                    className="font-mono text-sm"
                  />
                </Card>
            </div>

            {isAdmin ? (
              <div className="flex shrink-0 justify-end gap-3 border-t border-gray-100 bg-white px-6 py-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-primary font-medium text-primary-foreground hover:bg-primary/90"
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
            ) : null}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}