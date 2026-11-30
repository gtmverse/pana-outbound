import {
  useState,
  useEffect,
  useRef,
  type FormEvent,
  type ChangeEvent,
  type ReactElement,
} from "react";
import SettingsLayout from "@/components/settings/settings-layout";
import { SectionLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import apiClient from "@/lib/apiClient";
import useSWR, { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import Link from "next/link";
import { ChevronRight, Info, Loader2 } from "lucide-react";
import { workspacePath } from "@/lib/workspacePath";
import { WorkspaceDeletionWizard } from "@/components/settings/workspace-deletion-wizard";
import { CloseAccountSection } from "@/components/settings/close-account-section";
import { useRouter } from "next/router";
import { getPlanSegmentFromMe } from "@/lib/authConfig";

type WorkspaceFormState = {
  name: string;
  domain: string;
  description: string;
  industry: string;
  company_size: string;
};

const emptyForm: WorkspaceFormState = {
  name: "",
  domain: "",
  description: "",
  industry: "",
  company_size: "",
};

function FieldLabel({
  htmlFor,
  children,
  required,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <Label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-gray-900"
    >
      {children}
      {required ? (
        <span className="ml-0.5 text-red-500" aria-hidden>
          *
        </span>
      ) : null}
    </Label>
  );
}

export default function GeneralPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [formData, setFormData] = useState<WorkspaceFormState>({ ...emptyForm });
  const [originalData, setOriginalData] =
    useState<WorkspaceFormState | null>(null);
  const [revealPersonalEmails, setRevealPersonalEmails] = useState(true);
  const [revealPhoneNumber, setRevealPhoneNumber] = useState(false);
  const [savingEnrichment, setSavingEnrichment] = useState(false);
  const didHydrateFromApi = useRef(false);

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const isAdmin = userData?.permissions?.is_workspace_admin;
  const isOlai =
    Boolean(userData) && getPlanSegmentFromMe(userData) === "individual";
  const isOwner =
    userData?.user?.id != null &&
    userData?.active_workspace?.owner != null &&
    String(userData.user.id) === String(userData.active_workspace.owner);

  useEffect(() => {
    if (router.query.workspaceDeletionScheduled === "1") {
      toast.success("Workspace deletion scheduled");
      router.replace(
        workspaceId
          ? workspacePath(workspaceId, "/settings/general")
          : "/onboarding",
        undefined,
        { shallow: true },
      );
    }
  }, [router.query.workspaceDeletionScheduled, workspaceId, router]);

  useEffect(() => {
    if (router.query.workspaceDeleted === "1") {
      toast.success("Workspace deleted successfully");
      router.replace(
        workspaceId
          ? workspacePath(workspaceId, "/settings/general")
          : "/onboarding",
        undefined,
        { shallow: true },
      );
    }
  }, [router.query.workspaceDeleted, workspaceId, router]);

  const { data: options } = useSWR("onboarding-options", () =>
    apiClient.getOnboardingOptions(),
  );
  const industries = options?.industries ?? [];
  const companySizes = options?.company_sizes ?? [];

  const { data: workspaceData, mutate } = useSWR(
    workspaceId ? `/workspace/${workspaceId}/settings` : null,
    () => (workspaceId ? apiClient.getWorkspaceSettings(workspaceId) : null),
  );

  useEffect(() => {
    if (!workspaceData || didHydrateFromApi.current) return;
    didHydrateFromApi.current = true;

    const initial: WorkspaceFormState = {
      name: workspaceData.name || "",
      domain: workspaceData.domain || "",
      description: workspaceData.metadata?.description || "",
      industry: workspaceData.metadata?.industry || "",
      company_size: workspaceData.metadata?.company_size || "",
    };
    setFormData(initial);
    setOriginalData(initial);
    setRevealPersonalEmails(
      workspaceData.apollo_reveal_personal_emails !== false,
    );
    setRevealPhoneNumber(workspaceData.apollo_reveal_phone_number === true);
  }, [workspaceData]);

  const handleEnrichmentToggle = async (
    field: "apollo_reveal_personal_emails" | "apollo_reveal_phone_number",
    value: boolean,
  ) => {
    if (!workspaceId || !isAdmin) return;
    const prevEmails = revealPersonalEmails;
    const prevPhone = revealPhoneNumber;
    if (field === "apollo_reveal_personal_emails") {
      setRevealPersonalEmails(value);
    } else {
      setRevealPhoneNumber(value);
    }
    setSavingEnrichment(true);
    try {
      await apiClient.updateWorkspaceSettings(workspaceId, { [field]: value });
      await mutate();
      toast.success("Enrichment settings saved");
    } catch (error: unknown) {
      if (field === "apollo_reveal_personal_emails") {
        setRevealPersonalEmails(prevEmails);
      } else {
        setRevealPhoneNumber(prevPhone);
      }
      const message =
        error instanceof Error
          ? error.message
          : "Failed to update enrichment settings";
      toast.error(message);
    } finally {
      setSavingEnrichment(false);
    }
  };

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const isDirty =
    originalData &&
    (formData.name !== originalData.name ||
      formData.domain !== originalData.domain ||
      formData.description !== originalData.description ||
      formData.industry !== originalData.industry ||
      formData.company_size !== originalData.company_size);

  const handleDiscard = () => {
    if (originalData) setFormData(originalData);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (!formData.name.trim()) {
      toast.error("Workspace name is required");
      return;
    }

    if (!workspaceId) {
      toast.error("Workspace not found");
      return;
    }

    if (!originalData) {
      toast.error("Settings not loaded yet");
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {};

      if (formData.name.trim() !== originalData.name.trim()) {
        payload.name = formData.name.trim();
      }
      if (formData.domain.trim() !== (originalData.domain || "").trim()) {
        payload.domain = formData.domain.trim() || null;
      }
      if (
        formData.description !== originalData.description ||
        formData.industry !== originalData.industry ||
        formData.company_size !== originalData.company_size
      ) {
        payload.metadata = {
          description: formData.description,
          industry: formData.industry,
          company_size: formData.company_size,
        };
      }

      if (Object.keys(payload).length === 0) {
        toast.success("No changes to save");
        return;
      }

      await apiClient.updateWorkspaceSettings(workspaceId, payload);
      toast.success("Settings saved");
      await mutate();
      await globalMutate("user-profile");
      setOriginalData(formData);
    } catch (error: unknown) {
      const err = error as Error & {
        details?: Record<string, string | string[]>;
      };
      const nameErr = err.details?.name;
      const fieldErr = nameErr;
      const message = Array.isArray(fieldErr)
        ? fieldErr[0]
        : typeof fieldErr === "string"
          ? fieldErr
          : err instanceof Error
            ? err.message
            : "Failed to update workspace settings";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  if (!workspaceData) {
    return (
      <SettingsLayout activeSection="/settings/general">
        <div className="flex min-h-[50vh] items-center justify-center">
          <SectionLoader />
        </div>
      </SettingsLayout>
    );
  }

  return (
    <SettingsLayout activeSection="/settings/general">
      <div className="mx-auto max-w-2xl px-8 py-8">
        <div className="mb-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
                General
              </h1>
              <p className="mt-1 text-sm text-gray-500">
                {isOlai
                  ? "Your company and enrichment settings."
                  : "Manage your workspace details."}
              </p>
            </div>
            {!isAdmin ? (
              <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">
                View only
              </span>
            ) : null}
          </div>
        </div>

        {isOlai ? null : (
        <div className="mb-8 flex gap-2.5 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          <p>
            Changes on this page apply to the current workspace only.
          </p>
        </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8">
          <div>
            <h2 className="text-base font-semibold text-gray-900">
              {isOlai ? "Your company" : "Workspace"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {isOlai
                ? "Shown on your account and used for expenses."
                : "Basic information about your workspace"}
            </p>
            <div className="mt-5 space-y-5">
              <div>
                <FieldLabel htmlFor="name" required>
                  {isOlai ? "Company name" : "Name"}
                </FieldLabel>
                <Input
                  id="name"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="Acme Events"
                  required
                  disabled={!isAdmin}
                  className="h-10 max-w-xl rounded-lg border-gray-200 bg-white"
                />
              </div>

              <div>
                <FieldLabel htmlFor="base-currency-display">
                  Base currency
                </FieldLabel>
                <div className="flex max-w-xl gap-2">
                  <Select value={workspaceData.currency || "USD"} disabled>
                    <SelectTrigger
                      id="base-currency-display"
                      className="h-10 flex-1 rounded-lg border-gray-200 bg-white disabled:cursor-default disabled:opacity-100"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={workspaceData.currency || "USD"}>
                        {workspaceData.currency || "USD"}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  {workspaceId ? (
                    <Link
                      href={workspacePath(workspaceId, "/settings/currencies")}
                      className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
                    >
                      Manage
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  ) : null}
                </div>
                {isOlai ? (
                  <p className="mt-1.5 text-sm text-gray-500">
                    Used for tracking event expenses.
                  </p>
                ) : null}
              </div>

              <div>
                <FieldLabel htmlFor="domain">Website</FieldLabel>
                <Input
                  id="domain"
                  name="domain"
                  type="url"
                  value={formData.domain}
                  onChange={handleChange}
                  placeholder="https://example.com"
                  disabled={!isAdmin}
                  className="h-10 max-w-xl rounded-lg border-gray-200 bg-white"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 pt-8">
            <h2 className="text-base font-semibold text-gray-900">
              {isOlai ? "About your work" : "Company"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {isOlai ? "Optional" : "Optional details about your organization"}
            </p>
            <div className="mt-5 space-y-5">
              <div>
                <FieldLabel htmlFor="description">Description</FieldLabel>
                <Textarea
                  id="description"
                  name="description"
                  value={formData.description}
                  onChange={handleChange}
                  placeholder={
                    isOlai ? "What you or your company does" : "Optional"
                  }
                  rows={3}
                  disabled={!isAdmin}
                  className="max-w-xl resize-none rounded-lg border-gray-200 text-sm"
                />
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="industry">Industry</FieldLabel>
                  <Select
                    value={formData.industry || undefined}
                    onValueChange={(value) =>
                      setFormData((prev) => ({ ...prev, industry: value }))
                    }
                    disabled={!isAdmin}
                  >
                    <SelectTrigger
                      id="industry"
                      className="h-10 rounded-lg border-gray-200 bg-white"
                    >
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      {industries.map((industry: string) => (
                        <SelectItem key={industry} value={industry}>
                          {industry}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <FieldLabel htmlFor="company_size">Company size</FieldLabel>
                  <Select
                    value={formData.company_size || undefined}
                    onValueChange={(value) =>
                      setFormData((prev) => ({ ...prev, company_size: value }))
                    }
                    disabled={!isAdmin}
                  >
                    <SelectTrigger
                      id="company_size"
                      className="h-10 rounded-lg border-gray-200 bg-white"
                    >
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      {companySizes.map((size: string) => (
                        <SelectItem key={size} value={size}>
                          {size}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          {isAdmin ? (
            <div className="flex justify-end gap-3 border-t border-gray-200 pt-6">
              {isDirty ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={handleDiscard}
                  className="rounded-lg"
                >
                  Discard
                </Button>
              ) : null}
              <Button
                type="submit"
                disabled={saving || !isDirty}
                className="rounded-lg"
              >
                {saving ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving
                  </>
                ) : (
                  "Save changes"
                )}
              </Button>
            </div>
          ) : null}
        </form>

        <section className="mt-10 border-t border-gray-200 pt-8">
          <h2 className="text-base font-semibold text-gray-900">
            Lead enrichment
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            {isOlai
              ? "Fill in details missing from your contacts. Choose what Olai should look for. Each lookup uses credits, and phone numbers use more than emails."
              : "Enrich your leads with missing contact information. Choose which details you want to find. Email enrichment uses fewer credits, while phone enrichment uses more credits and may take longer."}
          </p>
          <div className="mt-5 space-y-3">
            <div className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-gray-900">
                  {isOlai ? "Find email addresses" : "Find personal email addresses"}
                </p>
                <p className="mt-0.5 text-sm text-gray-500">
                  {isOlai
                    ? "Find a contact's email when it's missing from their card or record. Uses credits."
                    : "Find a lead's email when it is missing from the captured business card or lead record. Uses enrichment credits."}
                </p>
              </div>
              <Switch
                checked={revealPersonalEmails}
                disabled={!isAdmin || savingEnrichment}
                onCheckedChange={(checked) =>
                  void handleEnrichmentToggle(
                    "apollo_reveal_personal_emails",
                    checked,
                  )
                }
              />
            </div>
            <div className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-gray-900">
                  Find phone numbers
                </p>
                <p className="mt-0.5 text-sm text-gray-500">
                  {isOlai
                    ? "Find a contact's mobile or direct number when it's missing. Uses more credits, and results can take a little longer."
                    : "Find a lead's mobile or direct phone number when it is missing from the lead record. Uses more credits and may be available after enrichment is complete."}
                </p>
              </div>
              <Switch
                checked={revealPhoneNumber}
                disabled={!isAdmin || savingEnrichment}
                onCheckedChange={(checked) =>
                  void handleEnrichmentToggle(
                    "apollo_reveal_phone_number",
                    checked,
                  )
                }
              />
            </div>
          </div>
        </section>

        {isOwner && workspaceId ? (
          <CloseAccountSection workspaceId={workspaceId} />
        ) : null}
      </div>
    </SettingsLayout>
  );
}

GeneralPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
