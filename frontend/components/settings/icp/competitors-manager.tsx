import { useState, type FormEvent } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  createCompetitor,
  deleteCompetitor,
  domainOf,
  listCompetitors,
  updateCompetitor,
  type Competitor,
} from "@/lib/icpProfiles";

export function competitorsKey(workspaceId?: string) {
  return workspaceId ? ["workspace-competitors", workspaceId] : null;
}

export function useCompetitors(workspaceId?: string) {
  return useSWR(competitorsKey(workspaceId), () => listCompetitors(workspaceId!));
}

const EMPTY = { name: "", website: "", extras: "" };

/** Workspace-wide competitor list. Each competitor is matched by its confirmed domains. */
export function CompetitorsManager({
  workspaceId,
  canEdit,
}: {
  workspaceId: string;
  canEdit: boolean;
}) {
  const { data: competitors = [], isLoading, mutate } = useCompetitors(workspaceId);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const previewDomain = domainOf(form.website.trim());

  const reset = () => {
    setForm(EMPTY);
    setEditingId(null);
    setError("");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    const extrasRaw = form.extras
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const extras = extrasRaw.map(domainOf);
    if (!name || !previewDomain || extras.some((d) => !d)) {
      setError("Enter a name and a valid website / additional domains.");
      return;
    }
    const payload = {
      name,
      domain: previewDomain,
      additional_domains: [...new Set(extras.filter((d) => d !== previewDomain))],
    };
    setSaving(true);
    try {
      if (editingId) await updateCompetitor(workspaceId, editingId, payload);
      else await createCompetitor(workspaceId, payload);
      toast.success(editingId ? "Competitor updated" : "Competitor added");
      reset();
      await mutate();
    } catch (err: any) {
      setError(err?.message || "Could not save competitor");
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (c: Competitor) => {
    setEditingId(c.id);
    setForm({
      name: c.name,
      website: c.domain,
      extras: (c.additional_domains || []).join(", "),
    });
    setError("");
  };

  const remove = async (c: Competitor) => {
    if (!confirm(`Remove ${c.name} from the workspace competitor list?`)) return;
    try {
      await deleteCompetitor(workspaceId, c.id);
      if (editingId === c.id) reset();
      await mutate();
      toast.success("Competitor removed");
    } catch (err: any) {
      toast.error(err?.message || "Could not remove competitor");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-gray-600">
          One confirmed list, reused by every ICP. Companies and contacts are matched by domain.
        </p>
        <Badge variant="secondary" className="shrink-0">
          {competitors.length} {competitors.length === 1 ? "company" : "companies"}
        </Badge>
      </div>

      <div className="divide-y divide-gray-100 rounded-lg border border-gray-200">
        {isLoading ? (
          <div className="flex items-center gap-2 px-4 py-5 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading competitors…
          </div>
        ) : competitors.length === 0 ? (
          <p className="px-4 py-5 text-center text-sm text-gray-500">
            No competitors yet. Add a company name and its confirmed website below.
          </p>
        ) : (
          competitors.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-gray-900">{c.name}</p>
                <p className="truncate text-xs text-gray-500">
                  {c.domain}
                  {c.additional_domains?.length
                    ? ` · Additional: ${c.additional_domains.join(", ")}`
                    : ""}
                </p>
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => startEdit(c)}
                    aria-label={`Edit ${c.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => remove(c)}
                    className="text-red-600 hover:text-red-700"
                    aria-label={`Remove ${c.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {canEdit && (
        <form
          onSubmit={submit}
          className="space-y-4 rounded-lg border border-gray-200 bg-gray-50/60 p-4"
        >
          <p className="text-sm font-semibold text-gray-900">
            {editingId ? "Edit competitor" : "Add competitor"}
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="competitor-name" className="text-[13px]">
                Company name
              </Label>
              <Input
                id="competitor-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Competitor name"
                className="h-10 bg-white"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="competitor-website" className="text-[13px]">
                Website
              </Label>
              <Input
                id="competitor-website"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                placeholder="https://competitor.com"
                className="h-10 bg-white"
              />
              <p className="text-xs text-gray-500">
                {form.website.trim()
                  ? previewDomain
                    ? `Matching domain: ${previewDomain}`
                    : "Enter a valid website to populate its matching domain."
                  : "The domain is filled from the website for you to confirm."}
              </p>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="competitor-extras" className="text-[13px]">
                Additional domains (optional)
              </Label>
              <Input
                id="competitor-extras"
                value={form.extras}
                onChange={(e) => setForm({ ...form, extras: e.target.value })}
                placeholder="brand.com, subsidiary.com"
                className="h-10 bg-white"
              />
              <p className="text-xs text-gray-500">
                Separate confirmed domains with commas. Subdomains of a listed domain are included.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingId ? "Update competitor" : "Add to workspace list"}
            </Button>
            <Button type="button" variant="outline" onClick={reset}>
              {editingId ? "Cancel" : "Clear"}
            </Button>
            {error && (
              <span role="alert" className="text-sm text-red-600">
                {error}
              </span>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
