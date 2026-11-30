// @ts-nocheck
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import Head from "next/head";
import {
  ArrowLeft, LayoutTemplate, BarChart2, FileText,
  Mail, Share2, Settings, Check, Loader2, Eye, Undo2, Redo2,
} from "lucide-react";
import { ColorPicker } from "@/components/forms/ColorPicker";
import { SurfaceBackgroundPicker } from "@/components/forms/SurfaceBackgroundPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { apiClient } from "@/lib/apiClient";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { PageLoader } from "@/components/ui/loader";
import { workspacePath } from "@/lib/workspacePath";

import FormCanvas from "@/components/forms/FormCanvas";
import FieldSettingsPanel from "@/components/forms/FieldSettingsPanel";
import AnalyticsTab from "@/components/forms/AnalyticsTab";
import ResponsesTable from "@/components/forms/ResponsesTable";
import ResponseEmailTab from "@/components/forms/ResponseEmailTab";
import SharePanel from "@/components/forms/SharePanel";
import FormSettingsTab from "@/components/forms/FormSettingsTab";
import { FormEditorLeftSidebar } from "@/components/forms/FormEditorLeftSidebar";

import type { FormField, FieldType, FormData } from "@/components/forms/field-types";
import { FORM_BOX_WIDTH_OPTIONS, DEFAULT_SUCCESS_FOLLOWUP_TEXT } from "@/components/forms/field-types";
import { defaultField } from "@/components/forms/field-utils";

type Tab = "editor" | "settings" | "analytics" | "responses" | "email" | "share";

const TABS: { id: Tab; label: string; icon: any }[] = [
  { id: "editor",    label: "Editor",    icon: LayoutTemplate },
  { id: "analytics", label: "Analytics", icon: BarChart2 },
  { id: "responses", label: "Responses", icon: FileText },
  { id: "email",     label: "Email",     icon: Mail },
  { id: "share",     label: "Share",     icon: Share2 },
  { id: "settings",  label: "Settings",  icon: Settings },
];

function hydrateFormSettings(raw: Record<string, unknown> | undefined) {
  const s = raw ?? {};
  return {
    form_title: (s.form_title as string) ?? "",
    form_description: (s.form_description as string) ?? "",
    submit_text: (s.submit_text as string) ?? "Submit",
    success_message:
      (s.success_message as string) ?? "Thank you for your submission!",
    success_followup_text: (s.success_followup_text as string) ?? "",
    post_submit_action:
      (s.post_submit_action as "thank_you" | "redirect") ??
      ((s.redirect_url as string)?.trim() ? "redirect" : "thank_you"),
    redirect_url: (s.redirect_url as string) ?? "",
    redirect_target: (s.redirect_target as "same_tab" | "new_tab") ?? "same_tab",
    background_color: (s.background_color as string) ?? "",
    form_bg_color: (s.form_bg_color as string) ?? "",
    label_color: (s.label_color as string) ?? "",
    label_font_size: (s.label_font_size as "sm" | "md" | "lg") ?? "md",
    alignment: (s.alignment as "left" | "center") ?? "left",
    input_height: (s.input_height as "sm" | "md" | "lg") ?? "md",
    input_border_radius:
      (s.input_border_radius as "none" | "sm" | "md" | "lg" | "full") ?? "md",
    input_border_color: (s.input_border_color as string) ?? "",
    button_color: (s.button_color as string) ?? "",
    button_text_color: (s.button_text_color as string) ?? "",
    button_width: (s.button_width as "full" | "half") ?? "full",
    button_align: (s.button_align as "left" | "center" | "right") ?? "left",
    vertical_position: (s.vertical_position as "top" | "center") ?? "top",
    form_box_width:
      (s.form_box_width as "default" | "medium" | "large" | "xl" | "full") ??
      "default",
    default_event_id: (s.default_event_id as string) || null,
    default_lead_status: (s.default_lead_status as string) || null,
    auto_convert_to_lead: Boolean(s.auto_convert_to_lead),
    confetti_enabled: s.confetti_enabled !== false,
  };
}

export default function FormEditorPage() {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const formId = router.isReady
    ? (Array.isArray(router.query.formId)
        ? router.query.formId[0]
        : router.query.formId)
    : undefined;

  const [aiAvailable, setAiAvailable] = useState(false);

  const [activeTab, setActiveTab] = useState<Tab>("editor");
  const [formName, setFormName] = useState("");
  const [fields, setFields] = useState<FormField[]>([]);
  const [formSettings, setFormSettings] = useState({
    form_title: "", form_description: "",
    submit_text: "Submit", success_message: "Thank you for your submission!",
    success_followup_text: "",
    post_submit_action: "thank_you" as "thank_you" | "redirect",
    redirect_url: "",
    redirect_target: "same_tab" as "same_tab" | "new_tab",
    background_color: "", form_bg_color: "",
    label_color: "", alignment: "left" as "left" | "center",
    label_font_size: "md" as "sm" | "md" | "lg",
    input_height: "md" as "sm" | "md" | "lg",
    input_border_radius: "md" as "none" | "sm" | "md" | "lg" | "full",
    input_border_color: "", button_color: "", button_text_color: "",
    button_width: "full" as "full" | "half",
    button_align: "left" as "left" | "center" | "right",
    vertical_position: "top" as "top" | "center",
    form_box_width: "default" as "default" | "medium" | "large" | "xl" | "full",
    default_event_id: null as string | null,
    default_lead_status: null as string | null,
    auto_convert_to_lead: false,
    confetti_enabled: true,
  });
  const [leadMapping, setLeadMapping] = useState<Record<string, string>>({});
  const [emailSettings, setEmailSettings] = useState({});
  const [savedEmailSnapshot, setSavedEmailSnapshot] = useState({});
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [formStatus, setFormStatus] = useState<"draft" | "published">("draft");
  const [formModule, setFormModule] = useState("leads");

  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const skipHistoryCapture = useRef(true);
  const lastHydratedFormIdRef = useRef<string | null>(null);

  const { data: formData, isLoading, mutate: mutateForm } = useSWR<FormData>(
    workspaceId && formId ? ["form", workspaceId, formId] : null,
    () => apiClient.getForm(workspaceId, formId)
  );

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    apiClient
      .getFormAiStatus(workspaceId)
      .then((data) => {
        if (!cancelled) setAiAvailable(Boolean(data?.available));
      })
      .catch(() => {
        if (!cancelled) setAiAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const applyFormFromServer = useCallback((form: FormData) => {
    if (!form?.id) return;
    setFormName(form.name ?? "");
    setFields(form.fields ?? []);
    setFormSettings(hydrateFormSettings(form.settings));
    setLeadMapping(form.lead_mapping ?? {});
    const snap = {
      fields: form.fields ?? [],
      formSettings: hydrateFormSettings(form.settings),
    };
    skipHistoryCapture.current = true;
    undoStackRef.current = [JSON.stringify(snap)];
    redoStackRef.current = [];
    void mutateForm(form, { revalidate: false });
  }, [mutateForm]);

  const { data: workspaceSettings } = useSWR(
    workspaceId ? ["workspace-settings", workspaceId] : null,
    () => apiClient.fetch(`/v1/workspaces/${workspaceId}/settings/`),
  );

  const { data: leadCustomFieldsData } = useSWR(
    workspaceId ? ["custom-fields-lead-form", workspaceId] : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/custom-fields/`, {
        params: { category: "lead" },
      }),
  );

  const leadCustomFields = useMemo(
    () => leadCustomFieldsData?.results ?? leadCustomFieldsData ?? [],
    [leadCustomFieldsData],
  );

  useEffect(() => {
    lastHydratedFormIdRef.current = null;
  }, [formId, workspaceId]);

  // Hydrate local state once per form record (avoid resetting on SWR revalidation)
  useEffect(() => {
    if (!formData?.id || !formId || formData.id !== formId) return;
    if (lastHydratedFormIdRef.current === formData.id) return;
    lastHydratedFormIdRef.current = formData.id;
    setFormName(formData.name ?? "");
    setFields(formData.fields ?? []);
    setFormSettings(hydrateFormSettings(formData.settings));
    setLeadMapping(formData.lead_mapping ?? {});
    const loadedEmail = formData.email_settings ?? {};
    setEmailSettings(loadedEmail);
    setSavedEmailSnapshot(loadedEmail);
    setFormStatus(formData.status ?? "draft");
    setFormModule(formData.module ?? "leads");

    const initialSnap = {
      fields: formData.fields ?? [],
      formSettings: hydrateFormSettings(formData.settings),
    };
    skipHistoryCapture.current = true;
    undoStackRef.current = [JSON.stringify(initialSnap)];
    redoStackRef.current = [];
  }, [formData, formId]);

  const selectedField = fields.find((f) => f.id === selectedFieldId) ?? null;

  const addField = (type: FieldType) => {
    const nf = defaultField(type);
    setFields((prev) => [...prev, nf]);
    setSelectedFieldId(nf.id);
  };

  const updateField = (updated: Partial<FormField>) => {
    setFields((prev) =>
      prev.map((f) =>
        f.id === selectedFieldId ? { ...f, ...updated } : f
      )
    );
  };

  const applyEditorSnapshot = useCallback((json: string) => {
    skipHistoryCapture.current = true;
    try {
      const parsed = JSON.parse(json);
      setFields(parsed.fields ?? []);
      setFormSettings(parsed.formSettings);
      setSelectedFieldId(null);
    } catch {
      //
    }
  }, []);

  const undo = useCallback(() => {
    if (undoStackRef.current.length <= 1) return;
    const current = undoStackRef.current.pop();
    redoStackRef.current.push(current);
    const prev = undoStackRef.current[undoStackRef.current.length - 1];
    applyEditorSnapshot(prev);
  }, [applyEditorSnapshot]);

  const redo = useCallback(() => {
    if (!redoStackRef.current.length) return;
    const next = redoStackRef.current.pop();
    undoStackRef.current.push(next);
    applyEditorSnapshot(next);
  }, [applyEditorSnapshot]);

  useEffect(() => {
    if (!formData) return;
    if (skipHistoryCapture.current) {
      skipHistoryCapture.current = false;
      return;
    }
    const t = setTimeout(() => {
      const snap = JSON.stringify({ fields, formSettings });
      const last = undoStackRef.current[undoStackRef.current.length - 1];
      if (last === snap) return;
      undoStackRef.current.push(snap);
      if (undoStackRef.current.length > 40) undoStackRef.current.shift();
      redoStackRef.current = [];
    }, 720);
    return () => clearTimeout(t);
  }, [fields, formSettings, formData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== "editor") return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, undo, redo]);

  const emailSettingsDirty = useMemo(
    () => JSON.stringify(emailSettings) !== JSON.stringify(savedEmailSnapshot),
    [emailSettings, savedEmailSnapshot],
  );

  const save = useCallback(async () => {
    if (!workspaceId || !formId) return;
    setSaving(true);
    try {
      await apiClient.updateForm(workspaceId, formId, {
        name: formName,
        fields,
        settings: formSettings,
        lead_mapping: leadMapping,
        email_settings: emailSettings,
      });
      setSavedEmailSnapshot(emailSettings);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }, [workspaceId, formId, formName, fields, formSettings, leadMapping, emailSettings]);

  const togglePublish = async () => {
    setPublishing(true);
    try {
      if (formStatus === "published") {
        await save();
        await apiClient.unpublishForm(workspaceId, formId);
        setFormStatus("draft");
      } else {
        await save();
        await apiClient.publishForm(workspaceId, formId);
        setFormStatus("published");
      }
    } finally {
      setPublishing(false);
    }
  };

  if (!router.isReady || isLoading || !formData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <PageLoader />
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-white overflow-hidden">
      <Head>
        <title>{formName || "Form Editor"}</title>
      </Head>

      {/* Top bar */}
      <div className="h-14 border-b border-gray-200 flex items-center px-4 shrink-0 bg-white z-10 relative">
        {/* Left: back + name + status */}
        <div className="flex items-center gap-3 min-w-0 flex-shrink-0">
          <button
            onClick={() => router.push(workspacePath(workspaceId, "/settings/forms"))}
            className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <Input
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            className="h-8 w-44 text-sm font-medium border-transparent hover:border-gray-200 focus:border-gray-300 bg-transparent"
            placeholder="Form name"
          />
          <span className={cn(
            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium flex-shrink-0",
            formStatus === "published" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"
          )}>
            <span className={cn("w-1.5 h-1.5 rounded-full", formStatus === "published" ? "bg-green-500" : "bg-gray-400")} />
            {formStatus === "published" ? "Published" : "Draft"}
          </span>
        </div>

        {/* Center: tabs — absolutely centered */}
        <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-0.5 bg-gray-100 p-0.5 rounded-lg">
          {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all",
                  activeTab === tab.id ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
                )}
              >
                {tab.label}
              </button>
            ))}
        </div>

        {/* Right: actions */}
        <div className="ml-auto flex items-center gap-2">
          {activeTab === "editor" && (
            <div className="hidden sm:flex items-center gap-1 pr-2 border-r border-gray-200">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2"
                onClick={undo}
                title="Undo (⌘Z)"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2"
                onClick={redo}
                title="Redo (⌘⇧Z)"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              window.open(
                `/f/${formId}?preview=1&workspace=${encodeURIComponent(workspaceId)}`,
                "_blank",
              )
            }
            className="h-8 gap-1.5 text-xs text-gray-500"
          >
            <Eye className="w-3.5 h-3.5" />
            Preview
          </Button>
          <Button variant="outline" size="sm" onClick={save} disabled={saving} className="h-8 gap-1.5 text-xs">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : saved ? <Check className="w-3.5 h-3.5 text-green-500" /> : null}
            {saving ? "Saving…" : saved ? "Saved!" : "Save Draft"}
          </Button>
          <Button
            size="sm"
            onClick={togglePublish}
            disabled={publishing}
            className={cn("h-8 text-xs gap-1.5", formStatus === "published" ? "bg-gray-700 hover:bg-gray-800" : "")}
          >
            {publishing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {formStatus === "published" ? "Unpublish" : "Publish"}
          </Button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-hidden min-h-0 flex flex-col">
        {activeTab === "editor" && (
          <div className="flex-1 min-h-0 flex">
            {workspaceId && formId ? (
              <FormEditorLeftSidebar
                workspaceId={workspaceId}
                formId={formId}
                aiAvailable={aiAvailable}
                onAddField={addField}
                onFormUpdated={applyFormFromServer}
              />
            ) : null}

            {/* Center: canvas */}
            <FormCanvas
              fields={fields}
              selectedId={selectedFieldId}
              onSelect={setSelectedFieldId}
              onChange={setFields}
              onAddField={addField}
              formName={formName}
              formDescription={formData.description}
              formSettings={formSettings}
            />

            {/* Right: settings panel */}
            <div className="w-96 shrink-0 min-h-0 border-l border-gray-200 bg-white overflow-y-auto">
              {selectedField ? (
                <FieldSettingsPanel
                  field={selectedField}
                  onUpdate={updateField}
                  leadMapping={leadMapping}
                  onLeadMappingUpdate={setLeadMapping}
                  module={formModule}
                  leadCustomFields={leadCustomFields}
                />
              ) : (
                <div className="p-5 space-y-6">

                  {/* ── Content ─────────────────────── */}
                  <div>
                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Content</p>
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <label className="text-[12px] font-medium text-gray-600">Form title (public)</label>
                        <Input value={formSettings.form_title ?? ""} onChange={(e) => setFormSettings((p) => ({ ...p, form_title: e.target.value }))} placeholder={formName || "Title shown to respondents"} className="h-9 text-sm" />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[12px] font-medium text-gray-600">Form description</label>
                        <textarea value={formSettings.form_description ?? ""} onChange={(e) => setFormSettings((p) => ({ ...p, form_description: e.target.value }))} placeholder="Short description under the title" rows={2} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-primary/20" />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[12px] font-medium text-gray-600">Submit button text</label>
                        <Input value={formSettings.submit_text ?? ""} onChange={(e) => setFormSettings((p) => ({ ...p, submit_text: e.target.value }))} placeholder="Submit" className="h-9 text-sm" />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[12px] font-medium text-gray-600">After submit</label>
                        <p className="text-[11px] text-gray-500 leading-snug">
                          Choose one — show a thank-you message or send visitors to a URL.
                        </p>
                        <div className="flex gap-2">
                          {([
                            { value: "thank_you" as const, label: "Thank you message" },
                            { value: "redirect" as const, label: "Redirect to URL" },
                          ]).map(({ value, label }) => (
                            <button
                              key={value}
                              type="button"
                              onClick={() => setFormSettings((p) => ({ ...p, post_submit_action: value }))}
                              className={cn(
                                "flex-1 py-1.5 rounded-lg border text-xs font-medium",
                                (formSettings.post_submit_action ?? "thank_you") === value
                                  ? "border-primary bg-primary/10 text-primary"
                                  : "border-gray-200 text-gray-500 hover:border-gray-300",
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {(formSettings.post_submit_action ?? "thank_you") === "thank_you" ? (
                        <>
                          <div className="space-y-2">
                            <label className="text-[12px] font-medium text-gray-600">Success message</label>
                            <textarea value={formSettings.success_message ?? ""} onChange={(e) => setFormSettings((p) => ({ ...p, success_message: e.target.value }))} placeholder="Thank you for your submission!" rows={2} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-primary/20" />
                          </div>
                          <div className="space-y-2">
                            <label className="text-[12px] font-medium text-gray-600">Thank-you paragraph</label>
                            <p className="text-[11px] text-gray-500 leading-snug">
                              Shown under the headline after someone submits (leave blank to use the default English text).
                            </p>
                            <textarea value={formSettings.success_followup_text ?? ""} onChange={(e) => setFormSettings((p) => ({ ...p, success_followup_text: e.target.value }))} placeholder={DEFAULT_SUCCESS_FOLLOWUP_TEXT} rows={3} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-primary/20" />
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="space-y-2">
                            <label className="text-[12px] font-medium text-gray-600">Redirect URL</label>
                            <Input value={formSettings.redirect_url ?? ""} onChange={(e) => setFormSettings((p) => ({ ...p, redirect_url: e.target.value }))} placeholder="https://..." className="h-9 text-sm" />
                          </div>
                          <div className="space-y-2">
                            <label className="text-[12px] font-medium text-gray-600">Open in</label>
                            <div className="flex gap-2">
                              {([
                                { value: "same_tab" as const, label: "Same page" },
                                { value: "new_tab" as const, label: "New tab" },
                              ]).map(({ value, label }) => (
                                <button
                                  key={value}
                                  type="button"
                                  onClick={() => setFormSettings((p) => ({ ...p, redirect_target: value }))}
                                  className={cn(
                                    "flex-1 py-1.5 rounded-lg border text-xs font-medium",
                                    (formSettings.redirect_target ?? "same_tab") === value
                                      ? "border-primary bg-primary/10 text-primary"
                                      : "border-gray-200 text-gray-500 hover:border-gray-300",
                                  )}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* ── Design ──────────────────────── */}
                  <div className="pt-3 border-t border-gray-100 space-y-4">
                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Design</p>

                    {/* Content alignment */}
                    <div className="space-y-2">
                      <label className="text-[12px] font-medium text-gray-600">Alignment</label>
                      <div className="flex gap-2">
                        {(["left", "center"] as const).map((a) => (
                          <button key={a} type="button" onClick={() => setFormSettings((p) => ({ ...p, alignment: a }))}
                            className={cn("flex-1 py-1.5 rounded-lg border text-xs font-medium capitalize",
                              (formSettings.alignment ?? "left") === a ? "border-primary bg-primary/10 text-primary" : "border-gray-200 text-gray-500 hover:border-gray-300")}>
                            {a}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Vertical position */}
                    <div className="space-y-2">
                      <label className="text-[12px] font-medium text-gray-600">Page position</label>
                      <div className="flex gap-2">
                        {(["top", "center"] as const).map((p) => (
                          <button key={p} type="button" onClick={() => setFormSettings((prev) => ({ ...prev, vertical_position: p }))}
                            className={cn("flex-1 py-1.5 rounded-lg border text-xs font-medium capitalize",
                              (formSettings.vertical_position ?? "top") === p ? "border-primary bg-primary/10 text-primary" : "border-gray-200 text-gray-500 hover:border-gray-300")}>
                            {p}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Form box width */}
                    <div className="space-y-2">
                      <label className="text-[12px] font-medium text-gray-600">Form box width</label>
                      <p className="text-xs text-gray-500 leading-snug">
                        Wider on desktop; stays edge-to-edge within page padding on phones.
                      </p>
                      <Select
                        value={formSettings.form_box_width ?? "default"}
                        onValueChange={(v) =>
                          setFormSettings((prev) => ({ ...prev, form_box_width: v }))
                        }
                      >
                        <SelectTrigger className="h-9 text-sm bg-white">
                          <SelectValue placeholder="Choose width" />
                        </SelectTrigger>
                        <SelectContent>
                          {FORM_BOX_WIDTH_OPTIONS.map(({ value, label }) => (
                            <SelectItem key={value} value={value} className="text-sm">
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Colors — page & form box support CSS gradients */}
                    <SurfaceBackgroundPicker
                      label="Page background"
                      value={formSettings.background_color}
                      defaultSolid="#e5e7eb"
                      onChange={(v) => setFormSettings((p) => ({ ...p, background_color: v }))}
                      onReset={() => setFormSettings((p) => ({ ...p, background_color: "" }))}
                    />
                    <SurfaceBackgroundPicker
                      label="Form box background"
                      value={formSettings.form_bg_color}
                      defaultSolid="#ffffff"
                      onChange={(v) => setFormSettings((p) => ({ ...p, form_bg_color: v }))}
                      onReset={() => setFormSettings((p) => ({ ...p, form_bg_color: "" }))}
                    />
                    <ColorPicker label="Label color" value={formSettings.label_color} onChange={(v) => setFormSettings((p) => ({ ...p, label_color: v }))} defaultColor="#374151" onReset={() => setFormSettings((p) => ({ ...p, label_color: "" }))} />
                    <div className="space-y-2">
                      <label className="text-[12px] font-medium text-gray-600">Label font size</label>
                      <div className="flex gap-2">
                        {(
                          [
                            { v: "sm" as const, t: "Small" },
                            { v: "md" as const, t: "Medium" },
                            { v: "lg" as const, t: "Large" },
                          ]
                        ).map(({ v: size, t: title }) => (
                          <button
                            key={size}
                            type="button"
                            onClick={() => setFormSettings((p) => ({ ...p, label_font_size: size }))}
                            className={cn(
                              "flex-1 py-1.5 rounded-lg border text-xs font-medium",
                              (formSettings.label_font_size ?? "md") === size
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-gray-200 text-gray-500 hover:border-gray-300"
                            )}
                          >
                            {title}
                          </button>
                        ))}
                      </div>
                    </div>
                    <ColorPicker label="Input border color" value={formSettings.input_border_color} onChange={(v) => setFormSettings((p) => ({ ...p, input_border_color: v }))} defaultColor="#e5e7eb" onReset={() => setFormSettings((p) => ({ ...p, input_border_color: "" }))} />
                    <ColorPicker label="Button color" value={formSettings.button_color} onChange={(v) => setFormSettings((p) => ({ ...p, button_color: v }))} defaultColor="#f97316" onReset={() => setFormSettings((p) => ({ ...p, button_color: "" }))} />
                    <ColorPicker label="Button text color" value={formSettings.button_text_color} onChange={(v) => setFormSettings((p) => ({ ...p, button_text_color: v }))} defaultColor="#ffffff" onReset={() => setFormSettings((p) => ({ ...p, button_text_color: "" }))} />

                    {/* Input height */}
                    <div className="space-y-2">
                      <label className="text-[12px] font-medium text-gray-600">Input height</label>
                      <div className="flex gap-2">
                        {(["sm", "md", "lg"] as const).map((h) => (
                          <button key={h} type="button" onClick={() => setFormSettings((p) => ({ ...p, input_height: h }))}
                            className={cn("flex-1 py-1.5 rounded-lg border text-xs font-medium",
                              (formSettings.input_height ?? "md") === h ? "border-primary bg-primary/10 text-primary" : "border-gray-200 text-gray-500 hover:border-gray-300")}>
                            {h === "sm" ? "Small" : h === "md" ? "Medium" : "Large"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Input border radius */}
                    <div className="space-y-2">
                      <label className="text-[12px] font-medium text-gray-600">Input border radius</label>
                      <select value={formSettings.input_border_radius ?? "md"} onChange={(e) => setFormSettings((p) => ({ ...p, input_border_radius: e.target.value as any }))}
                        className="w-full h-9 px-3 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-primary/20">
                        <option value="none">None (square)</option>
                        <option value="sm">Small</option>
                        <option value="md">Medium</option>
                        <option value="lg">Large</option>
                        <option value="full">Pill</option>
                      </select>
                    </div>

                    {/* Button width */}
                    <div className="space-y-2">
                      <label className="text-[12px] font-medium text-gray-600">Button width</label>
                      <div className="flex gap-2">
                        {(["full", "half"] as const).map((w) => (
                          <button key={w} type="button" onClick={() => setFormSettings((p) => ({ ...p, button_width: w }))}
                            className={cn("flex-1 py-1.5 rounded-lg border text-xs font-medium",
                              (formSettings.button_width ?? "full") === w ? "border-primary bg-primary/10 text-primary" : "border-gray-200 text-gray-500 hover:border-gray-300")}>
                            {w === "full" ? "Full width" : "Half width"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {(formSettings.button_width ?? "full") === "half" && (
                      <div className="space-y-2">
                        <label className="text-[12px] font-medium text-gray-600">Button alignment</label>
                        <div className="flex gap-2">
                          {(["left", "center", "right"] as const).map((a) => (
                            <button key={a} type="button" onClick={() => setFormSettings((p) => ({ ...p, button_align: a }))}
                              className={cn("flex-1 py-1.5 rounded-lg border text-xs font-medium capitalize",
                                (formSettings.button_align ?? "left") === a ? "border-primary bg-primary/10 text-primary" : "border-gray-200 text-gray-500 hover:border-gray-300")}>
                              {a}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "settings" && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <FormSettingsTab
              workspaceId={workspaceId}
              formModule={formModule}
              settings={formSettings}
              onChange={(patch) =>
                setFormSettings((prev) => ({ ...prev, ...patch }))
              }
            />
          </div>
        )}

        {activeTab === "analytics" && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <AnalyticsTab workspaceId={workspaceId} formId={formId} />
          </div>
        )}

        {activeTab === "responses" && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <ResponsesTable
              workspaceId={workspaceId}
              formId={formId}
              fields={fields}
            />
          </div>
        )}

        {activeTab === "email" && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <ResponseEmailTab
              emailSettings={emailSettings}
              onChange={setEmailSettings}
              fields={fields}
              workspaceId={workspaceId}
              onSave={save}
              saving={saving}
              saved={saved}
              isDirty={emailSettingsDirty}
            />
          </div>
        )}

        {activeTab === "share" && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <SharePanel
              formId={formId}
              formName={formData?.name}
              formStatus={formStatus}
              workspaceSlug={workspaceSettings?.slug}
              subdomainEnabled={workspaceSettings?.subdomain_enabled !== false}
              shareUtm={formData?.settings?.share_utm}
              defaultEventId={formData?.settings?.default_event_id || null}
            />
          </div>
        )}
      </div>
    </div>
  );
}

// No sidebar for the form editor — it owns its full layout
FormEditorPage.getLayout = (page: React.ReactNode) => page;
