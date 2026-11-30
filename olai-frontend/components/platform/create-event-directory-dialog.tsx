// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import toast from "react-hot-toast";
import { Dialog, DialogContent } from "@/components/ui/dialog";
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
import {
  createResourceDialogBodyClass,
  CreateResourceCancelButton,
  CreateResourceDialogFooter,
  CreateResourceDialogHeader,
  CreateResourceSubmitButton,
} from "@/components/settings/create-resource-dialog";
import apiClient from "@/lib/apiClient";
import { resolveUploadMimeType } from "@/lib/uploadMimeType";
import { cn } from "@/lib/utils";
import {
  AUDIENCE_SEGMENT_OPTIONS,
  EVENT_FORMAT_OPTIONS,
  EVENT_INDUSTRY_OPTIONS,
  EVENT_PRICE_BRACKET_OPTIONS,
  FIXED_CARD_FIELDS,
  STATUS_OPTIONS,
} from "@/lib/platform/eventDirectoryOptions";

const EMPTY_FORM = {
  name: "",
  status: "draft",
  event_dates_raw: "",
  location: "",
  industry: "",
  format: "",
  short_description: "",
  event_description: "",
  organiser_name: "",
  event_url: "",
  ticket_url: "",
  logo_url: "",
  audience_segment: "",
  price_bracket: "",
  registration_status: "",
  projected_attendees: "",
  ticket_price_entry: "",
  who_should_attend: "",
  who_should_not_attend: "",
  meta_title: "",
  meta_description: "",
  confirmed_attendees: "",
  speaker_count: "",
  speaker_detail: "",
  ticket_price_detail: "",
  exhibitor_count: "",
  sponsor_price_from: "",
  sponsor_price_to: "",
  past_editions: "",
  avg_deal_closed: "",
  networking_hours: "",
  sponsorship_tiers: "",
  exhibitors: "",
  sponsorship_pack_url: "",
  average_rating: "",
  review_count: "",
  card_1_stats: "",
  card_2_stats: "",
  card_3_stats: "",
};

function Field({
  id,
  label,
  required,
  children,
  className,
}: {
  id?: string;
  label: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-slate-600">
        {label}
        {required ? <span className="text-red-500"> *</span> : null}
      </Label>
      {children}
    </div>
  );
}

function OptionSelect({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
  placeholder: string;
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger className="h-10 rounded-lg border-gray-200">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {options.map((opt) => (
          <SelectItem key={opt} value={opt}>
            {opt}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function CreateEventDirectoryDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setForm(EMPTY_FORM);
      setSubmitting(false);
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }, [open]);

  const setField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleLogoUpload = async (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file (PNG, JPG, WebP, etc.)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be 5MB or smaller");
      return;
    }

    setUploading(true);
    try {
      const mimeType = resolveUploadMimeType(file);
      const presigned = await apiClient.getEventDirectoryLogoPresignedUrl({
        fileName: file.name,
        fileType: mimeType,
      });
      const uploadUrl = presigned.url || presigned.upload_url;
      const publicUrl = (presigned.publicUrl || presigned.public_url || "").trim();
      if (!uploadUrl) throw new Error("Missing upload URL");

      const res = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": mimeType },
        body: file,
      });
      if (!res.ok) throw new Error("Upload failed");

      setField("logo_url", publicUrl);
      toast.success("Logo uploaded");
    } catch (err) {
      toast.error(err?.message || "Could not upload logo");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleSubmit = async () => {
    const name = form.name.trim();
    if (!name) {
      toast.error("Event name is required");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...form,
        name,
        ...FIXED_CARD_FIELDS,
      };
      const result = await apiClient.bulkSyncEventDirectorySheet({
        creates: [payload],
      });
      toast.success(
        result?.created
          ? "Event created as unpublished"
          : "Event saved (name may already exist)",
      );
      onOpenChange(false);
      onCreated?.();
    } catch (err) {
      toast.error(err?.message || "Failed to create event");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(92vh,820px)] flex-col gap-0 overflow-hidden rounded-xl border border-gray-200 p-0 shadow-lg sm:max-w-[720px]">
        <CreateResourceDialogHeader title="Create event" />
        <div className={cn(createResourceDialogBodyClass, "space-y-6")}>
          <p className="text-sm text-muted-foreground">
            New events are saved as unpublished (draft). Switch status to
            Published in the grid when ready. Card headings and footer notes are
            set automatically.
          </p>

          <section className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Basics
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="dir-name" label="Events" required className="sm:col-span-2">
                <Input
                  id="dir-name"
                  value={form.name}
                  onChange={(e) => setField("name", e.target.value)}
                  placeholder="Event name"
                  className="h-10 rounded-lg border-gray-200"
                  autoFocus
                />
              </Field>
              <Field label="Status">
                <Select
                  value={form.status}
                  onValueChange={(v) => setField("status", v)}
                >
                  <SelectTrigger className="h-10 rounded-lg border-gray-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field id="dir-dates" label="Event Dates">
                <Input
                  id="dir-dates"
                  value={form.event_dates_raw}
                  onChange={(e) => setField("event_dates_raw", e.target.value)}
                  placeholder="Jun 22, 2026 - Jun 26, 2026"
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-location" label="Event Location">
                <Input
                  id="dir-location"
                  value={form.location}
                  onChange={(e) => setField("location", e.target.value)}
                  placeholder="City or venue"
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field label="Event Format">
                <OptionSelect
                  value={form.format}
                  onChange={(v) => setField("format", v)}
                  options={EVENT_FORMAT_OPTIONS}
                  placeholder="Select format"
                />
              </Field>
              <Field label="Event Industry">
                <OptionSelect
                  value={form.industry}
                  onChange={(v) => setField("industry", v)}
                  options={EVENT_INDUSTRY_OPTIONS}
                  placeholder="Select industry"
                />
              </Field>
              <Field label="Audience Segment">
                <OptionSelect
                  value={form.audience_segment}
                  onChange={(v) => setField("audience_segment", v)}
                  options={AUDIENCE_SEGMENT_OPTIONS}
                  placeholder="Select audience"
                />
              </Field>
              <Field label="Event Price Bracket">
                <OptionSelect
                  value={form.price_bracket}
                  onChange={(v) => setField("price_bracket", v)}
                  options={EVENT_PRICE_BRACKET_OPTIONS}
                  placeholder="Select price bracket"
                />
              </Field>
            </div>
          </section>

          <section className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Event logo
            </h3>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-gray-300 bg-slate-50">
                {form.logo_url ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={form.logo_url}
                      alt="Event logo"
                      className="h-full w-full object-contain p-1"
                    />
                    <button
                      type="button"
                      className="absolute right-1 top-1 rounded-full bg-white/90 p-0.5 text-slate-600 shadow-sm hover:text-slate-900"
                      onClick={() => setField("logo_url", "")}
                      aria-label="Remove logo"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : (
                  <ImagePlus className="h-6 w-6 text-slate-300" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => handleLogoUpload(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ImagePlus className="h-4 w-4" />
                  )}
                  {uploading ? "Uploading…" : "Upload image"}
                </button>
                <Input
                  value={form.logo_url}
                  onChange={(e) => setField("logo_url", e.target.value)}
                  placeholder="Or paste image URL"
                  className="h-10 rounded-lg border-gray-200"
                />
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Descriptions & links
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="dir-short"
                label="Short Description"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-short"
                  value={form.short_description}
                  onChange={(e) => setField("short_description", e.target.value)}
                  rows={2}
                  className="rounded-lg border-gray-200"
                />
              </Field>
              <Field
                id="dir-desc"
                label="Event Description"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-desc"
                  value={form.event_description}
                  onChange={(e) => setField("event_description", e.target.value)}
                  rows={3}
                  className="rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-organiser" label="Organiser Name">
                <Input
                  id="dir-organiser"
                  value={form.organiser_name}
                  onChange={(e) => setField("organiser_name", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-reg" label="Registration Status">
                <Input
                  id="dir-reg"
                  value={form.registration_status}
                  onChange={(e) =>
                    setField("registration_status", e.target.value)
                  }
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-url" label="Event Website">
                <Input
                  id="dir-url"
                  value={form.event_url}
                  onChange={(e) => setField("event_url", e.target.value)}
                  placeholder="https://"
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-ticket" label="Ticket URL">
                <Input
                  id="dir-ticket"
                  value={form.ticket_url}
                  onChange={(e) => setField("ticket_url", e.target.value)}
                  placeholder="https://"
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-projected" label="Projected Attendees">
                <Input
                  id="dir-projected"
                  value={form.projected_attendees}
                  onChange={(e) =>
                    setField("projected_attendees", e.target.value)
                  }
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-ticket-price" label="Ticket Price / Entry">
                <Input
                  id="dir-ticket-price"
                  value={form.ticket_price_entry}
                  onChange={(e) =>
                    setField("ticket_price_entry", e.target.value)
                  }
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field
                id="dir-attend"
                label="Who should attend"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-attend"
                  value={form.who_should_attend}
                  onChange={(e) =>
                    setField("who_should_attend", e.target.value)
                  }
                  rows={2}
                  className="rounded-lg border-gray-200"
                />
              </Field>
              <Field
                id="dir-not-attend"
                label="Who should not attend"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-not-attend"
                  value={form.who_should_not_attend}
                  onChange={(e) =>
                    setField("who_should_not_attend", e.target.value)
                  }
                  rows={2}
                  className="rounded-lg border-gray-200"
                />
              </Field>
            </div>
          </section>

          <section className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Extra directory fields
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="dir-meta-title" label="Meta Title">
                <Input
                  id="dir-meta-title"
                  value={form.meta_title}
                  onChange={(e) => setField("meta_title", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-confirmed" label="Confirmed Attendees">
                <Input
                  id="dir-confirmed"
                  value={form.confirmed_attendees}
                  onChange={(e) =>
                    setField("confirmed_attendees", e.target.value)
                  }
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field
                id="dir-meta-desc"
                label="Meta Description"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-meta-desc"
                  value={form.meta_description}
                  onChange={(e) => setField("meta_description", e.target.value)}
                  rows={2}
                  className="rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-speakers" label="Speaker Count">
                <Input
                  id="dir-speakers"
                  value={form.speaker_count}
                  onChange={(e) => setField("speaker_count", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-exhibitors-count" label="Exhibitor Count">
                <Input
                  id="dir-exhibitors-count"
                  value={form.exhibitor_count}
                  onChange={(e) => setField("exhibitor_count", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field
                id="dir-speaker-detail"
                label="Speaker Detail"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-speaker-detail"
                  value={form.speaker_detail}
                  onChange={(e) => setField("speaker_detail", e.target.value)}
                  rows={2}
                  className="rounded-lg border-gray-200"
                />
              </Field>
              <Field
                id="dir-ticket-detail"
                label="Ticket Price Detail"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-ticket-detail"
                  value={form.ticket_price_detail}
                  onChange={(e) =>
                    setField("ticket_price_detail", e.target.value)
                  }
                  rows={2}
                  className="rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-sponsor-from" label="Sponsor Price From">
                <Input
                  id="dir-sponsor-from"
                  value={form.sponsor_price_from}
                  onChange={(e) =>
                    setField("sponsor_price_from", e.target.value)
                  }
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-sponsor-to" label="Sponsor Price To">
                <Input
                  id="dir-sponsor-to"
                  value={form.sponsor_price_to}
                  onChange={(e) => setField("sponsor_price_to", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-past" label="Past Editions">
                <Input
                  id="dir-past"
                  value={form.past_editions}
                  onChange={(e) => setField("past_editions", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-deal" label="Avg Deal Closed">
                <Input
                  id="dir-deal"
                  value={form.avg_deal_closed}
                  onChange={(e) => setField("avg_deal_closed", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-networking" label="Networking Hours">
                <Input
                  id="dir-networking"
                  value={form.networking_hours}
                  onChange={(e) => setField("networking_hours", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-pack" label="Sponsorship Pack URL">
                <Input
                  id="dir-pack"
                  value={form.sponsorship_pack_url}
                  onChange={(e) =>
                    setField("sponsorship_pack_url", e.target.value)
                  }
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field
                id="dir-tiers"
                label="Sponsorship Tiers"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-tiers"
                  value={form.sponsorship_tiers}
                  onChange={(e) =>
                    setField("sponsorship_tiers", e.target.value)
                  }
                  rows={2}
                  className="rounded-lg border-gray-200"
                />
              </Field>
              <Field
                id="dir-exhibitors"
                label="Exhibitors"
                className="sm:col-span-2"
              >
                <Textarea
                  id="dir-exhibitors"
                  value={form.exhibitors}
                  onChange={(e) => setField("exhibitors", e.target.value)}
                  rows={2}
                  className="rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-rating" label="Average Rating">
                <Input
                  id="dir-rating"
                  value={form.average_rating}
                  onChange={(e) => setField("average_rating", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-reviews" label="Review Count">
                <Input
                  id="dir-reviews"
                  value={form.review_count}
                  onChange={(e) => setField("review_count", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-c1-stats" label="Card 1 Stats">
                <Input
                  id="dir-c1-stats"
                  value={form.card_1_stats}
                  onChange={(e) => setField("card_1_stats", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-c2-stats" label="Card 2 Stats">
                <Input
                  id="dir-c2-stats"
                  value={form.card_2_stats}
                  onChange={(e) => setField("card_2_stats", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
              <Field id="dir-c3-stats" label="Card 3 Stats">
                <Input
                  id="dir-c3-stats"
                  value={form.card_3_stats}
                  onChange={(e) => setField("card_3_stats", e.target.value)}
                  className="h-10 rounded-lg border-gray-200"
                />
              </Field>
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Fixed card copy
            </h3>
            <dl className="mt-2 space-y-2 text-xs text-slate-600">
              <div>
                <dt className="font-medium text-slate-700">Card 1 Heading</dt>
                <dd>{FIXED_CARD_FIELDS.card_1_heading}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-700">Card 1 Footer Note</dt>
                <dd>{FIXED_CARD_FIELDS.card_1_footer}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-700">Card 2 Heading</dt>
                <dd>{FIXED_CARD_FIELDS.card_2_heading}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-700">Card 2 Footer Note</dt>
                <dd>{FIXED_CARD_FIELDS.card_2_footer}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-700">Card 3 Heading</dt>
                <dd>{FIXED_CARD_FIELDS.card_3_heading}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-700">Card 3 Footer Note</dt>
                <dd>{FIXED_CARD_FIELDS.card_3_footer}</dd>
              </div>
            </dl>
          </section>
        </div>

        <CreateResourceDialogFooter>
          <CreateResourceCancelButton
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          />
          <CreateResourceSubmitButton
            onClick={handleSubmit}
            disabled={submitting || uploading || !form.name.trim()}
          >
            {submitting ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating…
              </span>
            ) : (
              "Create event"
            )}
          </CreateResourceSubmitButton>
        </CreateResourceDialogFooter>
      </DialogContent>
    </Dialog>
  );
}
