import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Loader2, UserPlus } from "lucide-react";

import apiClient from "@/lib/apiClient";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Fields = {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  company: string;
  job_title: string;
};

const EMPTY: Fields = { first_name: "", last_name: "", email: "", phone: "", company: "", job_title: "" };

const FIELD_LABELS: { key: keyof Fields; label: string; type?: string; half?: boolean }[] = [
  { key: "first_name", label: "First name *", half: true },
  { key: "last_name", label: "Last name", half: true },
  { key: "email", label: "Email", type: "email" },
  { key: "phone", label: "Phone", type: "tel" },
  { key: "company", label: "Company *", half: true },
  { key: "job_title", label: "Job title", half: true },
];

/**
 * Create a lead from what the visitor said in the conversation and link it: the form starts from
 * GET conversations/<id>/create-lead/ and saves through the lead API, POST leads/ with source
 * "conversation" and source_id = the conversation. If the first name + company is already a lead,
 * the lead API updates that lead and the conversation is linked to it. Email is optional.
 */
export function CreateLeadDialog({
  open,
  onOpenChange,
  workspaceId,
  conversationId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  conversationId: string;
  onDone: () => void;
}) {
  const base = `/v1/${workspaceId}/conversations/${conversationId}`;
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiClient
      .get(`${base}/create-lead/`)
      .then((suggested: Partial<Fields>) => {
        // Only this form's fields: the response also carries every other lead field and possible_matches.
        const picked = Object.fromEntries(Object.keys(EMPTY).map((key) => [key, suggested[key as keyof Fields] || ""]));
        setFields({ ...EMPTY, ...picked });
      })
      .catch(() => setFields(EMPTY))
      .finally(() => setLoading(false));
  }, [open, base]);

  const create = async () => {
    if (!fields.first_name.trim()) {
      toast.error("First name is required.");
      return;
    }
    if (!fields.company.trim()) {
      toast.error("Company is required.");
      return;
    }
    setSaving(true);
    try {
      const lead: { recaptured?: boolean; display_name?: string; duplicate?: string; message?: string } = await apiClient.post(`/v1/${workspaceId}/leads/`, {
        ...fields,
        source: "conversation",
        source_id: conversationId,
      });
      if (lead?.duplicate === "email") {
        // Another lead already has this email: nothing was created, changed or linked.
        toast.error(lead.message || "A lead with this email already exists.");
        return;
      }
      toast.success(lead?.recaptured ? `Linked to the existing lead ${lead.display_name || ""}`.trim() : "Lead created and linked");
      onOpenChange(false);
      onDone();
    } catch (error) {
      toast.error((error as Error)?.message || "Could not create the lead.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-lg rounded-2xl">
        <DialogHeader>
          <DialogTitle>Create a lead</DialogTitle>
          <DialogDescription>
            Filled in from what the visitor said. The summary, interest level and details are added to the lead.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-neutral-400" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {FIELD_LABELS.map(({ key, label, type, half }) => (
              <div key={key} className={half ? "col-span-1" : "col-span-2"}>
                <Label htmlFor={`lead-${key}`} className="text-xs text-neutral-600">
                  {label}
                </Label>
                <Input
                  id={`lead-${key}`}
                  type={type || "text"}
                  value={fields[key]}
                  onChange={(e) => setFields((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="mt-1"
                />
              </div>
            ))}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-neutral-200 px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={create}
            disabled={saving || loading}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            Create lead
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
