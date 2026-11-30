import { useEffect, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Loader2 } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { IcpProfilesDisabledRedirect } from "@/components/settings/icp/icp-profiles-disabled-redirect";
import { isIcpProfilesUiEnabled } from "@/lib/icpProfilesFeature";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CompetitorsManager } from "@/components/settings/icp/competitors-manager";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import {
  ICP_RANGE_PRESETS,
  domainOf,
  getCompanyProfile,
  saveCompanyProfile,
  type CompanyProfile,
} from "@/lib/icpProfiles";
import { useIcpOptionValues, useIcpRangeBands, useRefreshIcpOptions } from "@/lib/icpOptions";

const EMPTY: CompanyProfile = {
  name: "",
  legal_name: "",
  website: "",
  linkedin_url: "",
  industry: "",
  employee_count: "",
  hq_country: "",
  hq_city: "",
  description: "",
  products: "",
  value_proposition: "",
};

function Field({
  label,
  htmlFor,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-[13px] font-medium text-gray-800">
        {label}
      </Label>
      {children}
    </div>
  );
}

function SectionCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card className="overflow-hidden border-gray-200/90 shadow-sm">
      <div className="border-b border-gray-100 bg-gray-50/60 px-5 py-3.5 sm:px-6">
        <h2 className="text-sm font-semibold tracking-tight text-gray-900">{title}</h2>
        <p className="mt-0.5 text-xs text-gray-500">{description}</p>
      </div>
      <div className="space-y-5 p-5 sm:p-6">{children}</div>
    </Card>
  );
}

function CompanyProfileSettingsPageInner() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId: string | undefined = userData?.active_workspace?.id;
  const isAdmin = userData?.permissions?.is_workspace_admin === true;

  const { data, error: loadError, isLoading, mutate } = useSWR(
    workspaceId ? ["company-profile", workspaceId] : null,
    () => getCompanyProfile(workspaceId!),
  );

  const [form, setForm] = useState<CompanyProfile>(EMPTY);
  const [saving, setSaving] = useState(false);
  const refreshOptions = useRefreshIcpOptions();
  const industries = useIcpOptionValues(workspaceId, "industry");
  const locations = useIcpOptionValues(workspaceId, "location");
  const companySizes = useIcpRangeBands(workspaceId, "company_size", ICP_RANGE_PRESETS.companySizes);

  useEffect(() => {
    if (data) setForm({ ...EMPTY, ...data });
  }, [data]);

  const set = (key: keyof CompanyProfile) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  const text = (key: keyof CompanyProfile, label: string, placeholder = "", type = "text") => (
    <Field label={label} htmlFor={`company-${key}`}>
      <Input
        id={`company-${key}`}
        type={type}
        value={form[key]}
        onChange={(e) => set(key)(e.target.value)}
        placeholder={placeholder}
        disabled={!isAdmin}
        className="h-10 rounded-lg border-gray-200"
      />
    </Field>
  );

  const area = (key: keyof CompanyProfile, label: string, placeholder: string) => (
    <Field label={label} htmlFor={`company-${key}`} className="md:col-span-2">
      <Textarea
        id={`company-${key}`}
        value={form[key]}
        onChange={(e) => set(key)(e.target.value)}
        placeholder={placeholder}
        rows={3}
        disabled={!isAdmin}
        className="min-h-[88px] rounded-lg border-gray-200"
      />
    </Field>
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!workspaceId) return;
    if (!form.name.trim()) return toast.error("Add your company name.");
    if (form.website.trim() && !domainOf(form.website.trim()))
      return toast.error("Enter a valid company website.");
    setSaving(true);
    try {
      await saveCompanyProfile(workspaceId, form);
      toast.success("Company profile saved");
      void refreshOptions(workspaceId);
      await mutate();
    } catch (err: any) {
      toast.error(err?.message || "Could not save company profile");
    } finally {
      setSaving(false);
    }
  };

  if (!workspaceId) {
    return (
      <SettingsLayout activeSection="/settings/company-profile">
        <p className="p-6 text-gray-500">Loading workspace…</p>
      </SettingsLayout>
    );
  }

  return (
    <SettingsLayout activeSection="/settings/company-profile">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-6 pb-24 sm:p-8">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Company profile</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-gray-600">
            Tell Pana about your business, what you sell, and who you compete with. Your ICPs
            describe the customers you want to reach.
          </p>
        </div>

        {loadError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-100 bg-red-50 px-4 py-4 text-sm text-red-800">
            <span>Couldn&apos;t load company profile: {loadError.message || "request failed"}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => mutate()}>
              Retry
            </Button>
          </div>
        ) : isLoading ? (
          <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-8 text-gray-500">
            <Loader2 className="h-5 w-5 animate-spin" />
            Loading company profile…
          </div>
        ) : (
          <form id="company-profile-form" onSubmit={submit} className="space-y-5">
            <SectionCard title="Company details" description="Your workspace identity and business context.">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {text("name", "Company / brand name", "For example: Pana")}
                {text("legal_name", "Legal company name (optional)", "For example: Mathiverse Inc")}
                {text("website", "Website", "https://yourcompany.com")}
                {text("linkedin_url", "LinkedIn company page (optional)", "https://linkedin.com/company/…")}
                <Field label="Industry" htmlFor="company-industry">
                  <Input
                    id="company-industry"
                    list="company-industries"
                    value={form.industry}
                    onChange={(e) => set("industry")(e.target.value)}
                    placeholder="Select or enter industry"
                    disabled={!isAdmin}
                    className="h-10 rounded-lg border-gray-200"
                  />
                  <datalist id="company-industries">
                    {industries.map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Employee count" htmlFor="company-employee_count">
                  <Select
                    value={form.employee_count || undefined}
                    onValueChange={set("employee_count")}
                    disabled={!isAdmin}
                  >
                    <SelectTrigger id="company-employee_count" className="h-10 rounded-lg border-gray-200">
                      <SelectValue placeholder="Select company size" />
                    </SelectTrigger>
                    <SelectContent>
                      {companySizes.map(({ label: v }) => (
                        <SelectItem key={v} value={v}>
                          {v}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Headquarters country" htmlFor="company-hq_country">
                  <Input
                    id="company-hq_country"
                    list="company-countries"
                    value={form.hq_country}
                    onChange={(e) => set("hq_country")(e.target.value)}
                    placeholder="Select or enter country"
                    disabled={!isAdmin}
                    className="h-10 rounded-lg border-gray-200"
                  />
                  <datalist id="company-countries">
                    {locations.map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                </Field>
                {text("hq_city", "Headquarters city (optional)", "City")}
                {area("description", "About your company", "What does your business do?")}
              </div>
            </SectionCard>

            <SectionCard
              title="Products & positioning"
              description="Context for relevant recommendations and outreach."
            >
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {area("products", "Products / services", "List your main products or services.")}
                {area(
                  "value_proposition",
                  "Customer problems you solve",
                  "What value do you deliver, and how are you different?",
                )}
              </div>
            </SectionCard>

            {isAdmin && (
              <div className="flex justify-end">
                <Button type="submit" disabled={saving}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save company profile
                </Button>
              </div>
            )}
          </form>
        )}

        <SectionCard
          title="Competitors"
          description="Use “Exclude workspace competitors” in an ICP to apply this list."
        >
          <CompetitorsManager workspaceId={workspaceId} canEdit={isAdmin} />
        </SectionCard>
      </div>
    </SettingsLayout>
  );
}

export default function CompanyProfileSettingsPage() {
  return isIcpProfilesUiEnabled() ? <CompanyProfileSettingsPageInner /> : <IcpProfilesDisabledRedirect />;
}

CompanyProfileSettingsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
