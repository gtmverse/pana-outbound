"use client";

/**
 * Who a segment includes and leaves out, beyond its search filters:
 * countries, people other projects found, and uploaded lists.
 * Every change is saved on the segment (ICP) right away.
 */

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import { Ban, FileText, Globe2, Loader2, Plus, Upload, UserPlus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { errorMessage, outbound, type Icp, type IcpExclusions, type IcpIncludes } from "@/lib/outbound";

const MAX_BYTES = 5 * 1024 * 1024;

export function audienceOptionsKey(workspaceId: string) {
  return ["outbound-audience-options", workspaceId];
}

type Side = "include" | "exclude";

type Rules = {
  includeCountries: string[];
  excludeCountries: string[];
  includeProjects: string[];
  excludeProjects: string[];
  includeLists: string[];
  excludeLists: string[];
};

function rulesOf(icp: Icp): Rules {
  return {
    includeCountries: icp.filters?.person_locations ?? [],
    excludeCountries: icp.exclusions?.countries ?? [],
    includeProjects: icp.includes?.projects ?? [],
    excludeProjects: icp.exclusions?.projects ?? [],
    includeLists: icp.includes?.lists ?? [],
    excludeLists: icp.exclusions?.lists ?? [],
  };
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function CountryInput({ values, onChange, placeholder, tone }: { values: string[]; onChange: (v: string[]) => void; placeholder: string; tone: Side }) {
  const [text, setText] = useState("");
  const add = () => {
    const parts = text.split(",").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    onChange([...values, ...parts.filter((p) => !values.some((v) => v.toLowerCase() === p.toLowerCase()))]);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !text && values.length) {
      onChange(values.slice(0, -1));
    }
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-2 py-1.5 dark:border-border dark:bg-card">
      {values.map((v) => (
        <span
          key={v}
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
            tone === "include" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700",
          )}
        >
          {v}
          <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))} className="opacity-60 hover:opacity-100">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        onBlur={add}
        placeholder={values.length ? "" : placeholder}
        className="min-w-[8rem] flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}

function Pick({ on, tone, onClick, children, title }: { on: boolean; tone: Side; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
        on
          ? tone === "include"
            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
            : "border-red-200 bg-red-50 text-red-700"
          : "border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-border dark:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/** Include / leave out countries, other projects' people and uploaded lists. */
export function AudienceRulesCard({ workspaceId, icp, className, currentSite }: { workspaceId: string; icp: Icp; className?: string; currentSite?: string }) {
  const { data: options, mutate: mutateOptions } = useSWR(workspaceId ? audienceOptionsKey(workspaceId) : null, () => outbound.audienceOptions(workspaceId));
  const [rules, setRules] = useState<Rules>(() => rulesOf(icp));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const icpId = icp.id;

  useEffect(() => setRules(rulesOf(icp)), [icp]);

  const save = async (next: Rules) => {
    const prev = rules;
    setRules(next);
    setSaving(true);
    try {
      const exclusions: IcpExclusions = {
        ...icp.exclusions,
        countries: next.excludeCountries,
        projects: next.excludeProjects,
        lists: next.excludeLists,
      };
      const includes: IcpIncludes = { projects: next.includeProjects, lists: next.includeLists };
      const body: Partial<Icp> = { exclusions, includes };
      const countriesChanged = next.includeCountries.join("|") !== prev.includeCountries.join("|");
      if (countriesChanged) body.filters = { ...icp.filters, person_locations: next.includeCountries };
      await outbound.updateIcp(workspaceId, icpId, body);
      if (countriesChanged) void globalMutate(["outbound-icp-preview", workspaceId, icpId]);
    } catch (err) {
      setRules(prev);
      toast.error(errorMessage(err, "Could not save who to include and leave out"));
    } finally {
      setSaving(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error("That file is too big. Keep it under 5 MB.");
      return;
    }
    setUploading(true);
    try {
      const list = await outbound.uploadProspectList(workspaceId, file);
      await mutateOptions();
      toast.success(
        `Saved "${list.name}": ${list.people.toLocaleString()} with email` +
          (list.linkedin_only ? `, ${list.linkedin_only.toLocaleString()} LinkedIn only (looked up when used)` : ""),
      );
      await save({ ...rules, includeLists: [...rules.includeLists, list.id] });
    } catch (err) {
      toast.error(errorMessage(err, "Could not read that list"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const projects = (options?.projects ?? []).filter((p) => p.site !== currentSite);
  const lists = options?.lists ?? [];
  const count = Object.values(rules).reduce((n, v) => n + v.length, 0);

  const column = (side: Side) => {
    const inc = side === "include";
    const projKey = inc ? "includeProjects" : "excludeProjects";
    const listKey = inc ? "includeLists" : "excludeLists";
    const countryKey = inc ? "includeCountries" : "excludeCountries";
    const other = (k: keyof Rules) => (inc ? k.replace("include", "exclude") : k.replace("exclude", "include")) as keyof Rules;
    const pick = (k: keyof Rules, v: string) => {
      const next = { ...rules, [k]: toggle(rules[k], v) };
      // One person can't be both in and out: picking a side clears the other.
      if (next[k].includes(v)) next[other(k)] = next[other(k)].filter((x) => x !== v);
      void save(next);
    };
    return (
      <div className="min-w-0 space-y-3">
        <p className={cn("flex items-center gap-1.5 text-[12px] font-semibold", inc ? "text-emerald-800" : "text-red-700")}>
          {inc ? <UserPlus className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
          {inc ? "Include" : "Leave out"}
        </p>
        <div className="space-y-1.5">
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><Globe2 className="h-3 w-3" /> {inc ? "Only people in" : "People or companies in"}</p>
          <CountryInput
            tone={side}
            values={rules[countryKey]}
            placeholder={inc ? "e.g. United States" : "e.g. United Kingdom"}
            onChange={(v) => void save({ ...rules, [countryKey]: v })}
          />
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] text-muted-foreground">{inc ? "Everyone these projects found (emailed first)" : "Anyone these projects already found"}</p>
          {projects.length ? (
            <div className="flex flex-wrap gap-1.5">
              {projects.map((p) => (
                <Pick key={p.site} tone={side} on={rules[projKey].includes(p.site)} onClick={() => pick(projKey, p.site)} title={`${p.segments} segments`}>
                  {p.site} <span className="opacity-60">{p.people.toLocaleString()}</span>
                </Pick>
              ))}
            </div>
          ) : (
            <p className="text-[11px] italic text-muted-foreground">No other projects yet.</p>
          )}
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] text-muted-foreground">{inc ? "People on these lists (emailed first)" : "Anyone on these lists"}</p>
          <div className="flex flex-wrap gap-1.5">
            {lists.map((l) => (
              <Pick key={l.id} tone={side} on={rules[listKey].includes(l.id)} onClick={() => pick(listKey, l.id)} title={`${l.rows} rows`}>
                <FileText className="h-3 w-3" /> {l.name} <span className="opacity-60">{l.rows.toLocaleString()}</span>
              </Pick>
            ))}
            {inc ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-gray-300 px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60 dark:border-border dark:text-foreground"
              >
                {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : lists.length ? <Plus className="h-3 w-3" /> : <Upload className="h-3 w-3" />}
                Upload list
              </button>
            ) : !lists.length ? (
              <p className="text-[11px] italic text-muted-foreground">Upload a list to leave it out.</p>
            ) : null}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={cn("rounded-2xl border border-gray-200 bg-white px-4 py-3 dark:border-border dark:bg-card", className)}>
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
          <UserPlus className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-gray-950 dark:text-foreground">Include and leave out</p>
          <p className="text-[12px] text-muted-foreground">
            {count ? "Included people are emailed first, then Scout searches." : "Pick countries, earlier projects or uploaded lists for this segment."}
          </p>
        </div>
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /> : null}
      </div>
      <div className="mt-3 grid gap-4 border-t border-gray-100 pt-3 sm:grid-cols-2 dark:border-border">
        {column("include")}
        {column("exclude")}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Lists are CSV files with an email or LinkedIn URL per row. Rows with only a LinkedIn URL are looked up in Apollo when used (paid).
      </p>
      <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
    </div>
  );
}

/** "Upload list": store a CSV as a prospect list (tagged "List: <file name>"). */
export function UploadListButton({ workspaceId, onUploaded, className }: { workspaceId: string; onUploaded?: () => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error("That file is too big. Keep it under 5 MB.");
      return;
    }
    setBusy(true);
    try {
      const list = await outbound.uploadProspectList(workspaceId, file);
      void globalMutate(audienceOptionsKey(workspaceId));
      toast.success(
        `Saved "${list.name}": ${list.people.toLocaleString()} prospects tagged "List: ${list.name}"` +
          (list.linkedin_only ? `, ${list.linkedin_only.toLocaleString()} LinkedIn only` : "") +
          ". Include it in a segment to email them.",
      );
      onUploaded?.();
    } catch (err) {
      toast.error(errorMessage(err, "Could not read that list"));
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  };
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => ref.current?.click()}
        title="CSV with an email or LinkedIn URL per row"
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3.5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60 dark:border-border dark:bg-card dark:text-foreground",
          className,
        )}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4 text-emerald-600" />} Upload list
      </button>
      <input ref={ref} type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
    </>
  );
}
