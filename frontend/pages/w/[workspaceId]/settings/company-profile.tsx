import { useEffect, useState, type ReactElement } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Loader2, Sparkles } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ListInput, Panel } from "@/components/outbound/outbound-ui";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { errorMessage, outbound, type CompanyProfile } from "@/lib/outbound";
import { useAccess } from "@/lib/permissions";
import { ViewOnlyNotice } from "@/components/settings/view-only-notice";

const EMPTY: CompanyProfile = {
  website_url: "",
  company_name: "",
  summary: "",
  offering: "",
  value_props: [],
  proof_points: [],
  target_customers: [],
  competitors: [],
  tone: "",
  status: "empty",
};

function CompanyProfileSettingsPage() {
  const canEdit = useAccess().can("agent", "edit");
  const workspaceId = useWorkspaceId();
  const { data, error, isLoading, mutate } = useSWR(
    workspaceId ? ["outbound-company-profile", workspaceId] : null,
    () => outbound.getCompanyProfile(workspaceId as string),
    {
      refreshInterval: (latest) => (latest?.status === "analyzing" ? 3000 : 0),
    },
  );
  const [form, setForm] = useState<CompanyProfile>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    if (data && !dirty) setForm({ ...EMPTY, ...data });
  }, [data, dirty]);

  const set = <K extends keyof CompanyProfile>(k: K, v: CompanyProfile[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setDirty(true);
  };

  const save = async () => {
    if (!workspaceId) return;
    setSaving(true);
    try {
      const saved = await outbound.saveCompanyProfile(workspaceId, form);
      await mutate(saved, false);
      setDirty(false);
      toast.success("Company profile saved");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the company profile"));
    } finally {
      setSaving(false);
    }
  };

  const reanalyze = async () => {
    if (!workspaceId || !form.website_url.trim()) {
      toast.error("Enter your website first");
      return;
    }
    setAnalyzing(true);
    try {
      await outbound.analyzeWebsite(workspaceId, form.website_url.trim());
      setDirty(false);
      await mutate();
      toast.success("Analysing your website. Fields update when it finishes.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not start the analysis"));
    } finally {
      setAnalyzing(false);
    }
  };

  const busyAnalyzing = analyzing || data?.status === "analyzing";

  return (
    <SettingsLayout activeSection="/settings/company-profile">
      <div className="mx-auto w-full max-w-4xl space-y-6 p-6 pb-24 sm:p-8">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-foreground">Company profile</h1>
          <p className="mt-1.5 text-sm text-gray-600">
            What you sell and how you talk about it. Autopilot uses this to suggest ICPs and write emails.
          </p>
        </div>
        {!canEdit ? <ViewOnlyNotice /> : null}
        <fieldset disabled={!canEdit} className="min-w-0 space-y-6">

        {error ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">
            <span>Couldn&apos;t load the company profile.</span>
            <Button variant="outline" size="sm" onClick={() => mutate()}>
              Retry
            </Button>
          </div>
        ) : isLoading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : (
          <>
            <Panel title="Website" description="Re-analyse after big changes to your site.">
              <div className="flex flex-col gap-3 sm:flex-row">
                <Input
                  aria-label="Website URL"
                  value={form.website_url}
                  placeholder="https://yourcompany.com"
                  onChange={(e) => set("website_url", e.target.value)}
                />
                <Button variant="outline" className="gap-2" disabled={busyAnalyzing} onClick={() => void reanalyze()}>
                  {busyAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {busyAnalyzing ? "Analysing…" : "Analyse website"}
                </Button>
              </div>
              {data?.status === "failed" && data.error ? (
                <p className="mt-2 text-xs text-red-600">Last analysis failed: {data.error}</p>
              ) : null}
              {data?.analyzed_at ? (
                <p className="mt-2 text-xs text-gray-400">
                  Last analysed {new Date(data.analyzed_at).toLocaleString()}
                </p>
              ) : null}
            </Panel>

            <Panel title="About your company">
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="cp-name">Company name</Label>
                    <Input id="cp-name" value={form.company_name} onChange={(e) => set("company_name", e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cp-tone">Tone of voice</Label>
                    <Input id="cp-tone" value={form.tone} placeholder="Friendly, direct" onChange={(e) => set("tone", e.target.value)} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-summary">Summary</Label>
                  <Textarea id="cp-summary" rows={3} value={form.summary} onChange={(e) => set("summary", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-offering">What you sell</Label>
                  <Textarea id="cp-offering" rows={2} value={form.offering} onChange={(e) => set("offering", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-vp">Value propositions</Label>
                  <ListInput id="cp-vp" value={form.value_props ?? []} onChange={(v) => set("value_props", v)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-proof">Proof points</Label>
                  <ListInput id="cp-proof" value={form.proof_points ?? []} onChange={(v) => set("proof_points", v)} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="cp-targets">Typical customers</Label>
                    <ListInput id="cp-targets" value={form.target_customers ?? []} onChange={(v) => set("target_customers", v)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cp-comp">Competitors</Label>
                    <ListInput id="cp-comp" value={form.competitors ?? []} onChange={(v) => set("competitors", v)} />
                  </div>
                </div>
              </div>
            </Panel>

            <div className="flex justify-end">
              <Button disabled={!dirty || saving} onClick={() => void save()}>
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </>
        )}
        </fieldset>
      </div>
    </SettingsLayout>
  );
}

CompanyProfileSettingsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};

export default CompanyProfileSettingsPage;
