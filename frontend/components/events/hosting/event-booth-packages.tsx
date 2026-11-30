import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { AlertTriangle, Check, Copy, MoreHorizontal, Pencil, Plus, Store, Trash2, Users } from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SectionLoader } from "@/components/ui/loader";
import { tierStyle } from "@/components/events/hosting/tier-style";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import { cn } from "@/lib/utils";
import { getSharePlatformOrigin } from "@/lib/publicBaseDomain";
import { TIER_OPTIONS, tierLabel, type ExhibitorTier } from "@/lib/eventExhibitors";
import {
  createBoothPackage,
  deleteBoothPackage,
  formatMoney,
  getSalesSummary,
  listBoothPackages,
  parseMoney,
  toMajor,
  updateBoothPackage,
  type BoothPackage,
  type BoothPackageInput,
} from "@/lib/eventTicketing";

function errorMessage(err: unknown, fallback: string) {
  return err instanceof Error ? err.message : fallback;
}

/** Booth and sponsorship packages exhibitors can buy from the public event page. */
export default function EventBoothPackages({
  eventId,
  workspaceId,
  canEdit,
  onBooked,
}: {
  eventId: string;
  workspaceId: string;
  canEdit: boolean;
  onBooked?: () => void;
}) {
  const packagesSWR = useSWR(["booth-packages", eventId], () => listBoothPackages(workspaceId, eventId));
  const summarySWR = useSWR(["ticket-summary", eventId], () => getSalesSummary(workspaceId, eventId));
  const [editing, setEditing] = useState<BoothPackage | "new" | null>(null);
  const rows = packagesSWR.data ?? [];
  const currency = summarySWR.data?.currency ?? "USD";
  const payoutsReady = Boolean(summarySWR.data?.payouts?.can_take_payments);
  const booths = summarySWR.data?.booths;
  const shareOrigin = getSharePlatformOrigin();
  const publicUrl = shareOrigin ? `${shareOrigin}/e/${eventId}/exhibit` : "";

  const refresh = async () => {
    await Promise.all([packagesSWR.mutate(), summarySWR.mutate()]);
    onBooked?.();
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
            <Store className="h-4 w-4 text-gray-400" aria-hidden />
            Booth packages
          </h3>
          <p className="mt-0.5 max-w-2xl text-xs text-gray-500">
            Companies book and pay for a booth on the public event page. Each booking adds them as an exhibitor and invites
            the buyer to the exhibitor portal.
          </p>
        </div>
        <div className="flex gap-2">
          {publicUrl && rows.some((p) => p.is_active) ? (
            <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs" onClick={() => void copyTextToClipboard(publicUrl, "Booking page link copied")}>
              <Copy className="h-3.5 w-3.5" /> Copy booking link
            </Button>
          ) : null}
          {canEdit ? (
            <Button size="sm" className="h-9 gap-1.5 text-xs" onClick={() => setEditing("new")}>
              <Plus className="h-3.5 w-3.5" /> Add package
            </Button>
          ) : null}
        </div>
      </div>

      {booths?.booths_sold ? (
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
          {booths.booths_sold} booked online · {formatMoney(booths.gross_cents - booths.refunded_cents, currency)}
        </div>
      ) : null}

      {!payoutsReady && canEdit ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white px-4 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:from-amber-500/10 dark:to-card dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          Paid packages need payouts. Set them up in the Tickets tab.
        </div>
      ) : null}

      {packagesSWR.isLoading ? (
        <SectionLoader />
      ) : rows.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {/* Ghost previews show what a package looks like */}
          {(["gold", "silver"] as const).map((tier, i) => (
            <div key={tier} className="pointer-events-none select-none overflow-hidden rounded-2xl border border-dashed border-gray-200 opacity-60 dark:border-border" aria-hidden>
              <div className={cn("h-16 bg-gradient-to-r px-4 pt-3", tierStyle(tier).band, tierStyle(tier).ink)}>
                <span className="text-[10px] font-black uppercase tracking-[0.22em]">{tierLabel(tier)}</span>
              </div>
              <div className="space-y-2 bg-white p-4 dark:bg-card">
                <p className="text-sm font-semibold text-gray-400">{i ? "Startup table" : "Gold booth"}</p>
                <div className="h-2 w-3/4 rounded bg-gray-100 dark:bg-muted" />
                <div className="h-2 w-1/2 rounded bg-gray-100 dark:bg-muted" />
              </div>
            </div>
          ))}
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setEditing("new")}
            className="flex min-h-[150px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-white px-6 text-center transition-colors hover:border-gray-300 hover:bg-gray-50/60 disabled:cursor-default dark:border-border dark:bg-card"
          >
            <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Plus className="h-5 w-5" aria-hidden />
            </span>
            <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">Create your first package</span>
            <span className="mt-1 max-w-xs text-xs text-gray-500">A price, how many are available and what&apos;s included.</span>
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[...rows]
            .sort((a, b) => tierStyle(a.tier).rank - tierStyle(b.tier).rank)
            .map((p) => {
              const style = tierStyle(p.tier);
              const soldOut = p.remaining === 0;
              const pct = p.quantity ? Math.min(100, Math.round((p.sold / p.quantity) * 100)) : 0;
              return (
                <div
                  key={p.id}
                  className={cn(
                    "group flex flex-col overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)] transition-all hover:-translate-y-0.5 hover:shadow-lg dark:border-border dark:bg-card",
                    !p.is_active && "opacity-75",
                  )}
                >
                  <div className={cn("relative bg-gradient-to-r px-4 pb-4 pt-3", style.band, style.ink)}>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-[0.22em] opacity-90">{tierLabel(p.tier)}</span>
                      {canEdit ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="-mr-1 -mt-0.5 flex h-7 w-7 items-center justify-center rounded-md bg-black/10 opacity-80 transition hover:bg-black/20 hover:opacity-100"
                              aria-label={`Actions for ${p.name}`}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setEditing(p)}>
                              <Pencil className="mr-2 h-4 w-4" /> Edit
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={async () => {
                                try {
                                  await updateBoothPackage(workspaceId, eventId, p.id, { is_active: !p.is_active });
                                  await refresh();
                                } catch (err: unknown) {
                                  toast.error(errorMessage(err, "Could not update"));
                                }
                              }}
                            >
                              <Store className="mr-2 h-4 w-4" /> {p.is_active ? "Stop selling" : "Start selling"}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-red-600 focus:text-red-600"
                              onClick={async () => {
                                try {
                                  await deleteBoothPackage(workspaceId, eventId, p.id);
                                  toast.success("Package deleted");
                                  await refresh();
                                } catch (err: unknown) {
                                  toast.error(errorMessage(err, "Could not delete"));
                                }
                              }}
                            >
                              <Trash2 className="mr-2 h-4 w-4" /> Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </div>
                    <p className="mt-2 text-[26px] font-semibold leading-none tracking-tight tabular-nums">
                      {p.price_cents ? formatMoney(p.price_cents, currency) : "Free"}
                    </p>
                    <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,transparent_40%,rgba(255,255,255,.3)_50%,transparent_60%)] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{p.name}</p>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
                          !p.is_active ? "bg-gray-100 text-gray-500" : soldOut ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700",
                        )}
                      >
                        <span className={cn("h-1.5 w-1.5 rounded-full", !p.is_active ? "bg-gray-400" : soldOut ? "bg-rose-500" : "bg-emerald-500")} aria-hidden />
                        {!p.is_active ? "Off" : soldOut ? "Sold out" : "On sale"}
                      </span>
                    </div>
                    {p.description ? <p className="mt-1 line-clamp-2 text-xs text-gray-500">{p.description}</p> : null}

                    {p.includes.length ? (
                      <ul className="mt-3 space-y-1.5">
                        {p.includes.slice(0, 4).map((item) => (
                          <li key={item} className="flex items-start gap-2 text-xs text-gray-700 dark:text-gray-300">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" strokeWidth={3} aria-hidden />
                            <span>{item}</span>
                          </li>
                        ))}
                        {p.includes.length > 4 ? (
                          <li className="pl-5 text-[11px] text-gray-400">+{p.includes.length - 4} more</li>
                        ) : null}
                      </ul>
                    ) : null}

                    <div className="mt-auto pt-4">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="inline-flex items-center gap-1 text-gray-500">
                          {p.team_size ? (
                            <>
                              <Users className="h-3 w-3" aria-hidden /> {p.team_size} staff passes
                            </>
                          ) : (
                            "Booked"
                          )}
                        </span>
                        <span className="tabular-nums text-gray-500">
                          <span className="font-semibold text-gray-900 dark:text-gray-100">{p.sold}</span>
                          {p.quantity != null ? ` / ${p.quantity}` : " · no limit"}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                        <div className={cn("h-full rounded-full", style.swatch)} style={{ width: `${p.quantity ? pct : p.sold ? 100 : 0}%`, opacity: p.quantity ? 1 : 0.35 }} />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          {canEdit ? (
            <button
              type="button"
              onClick={() => setEditing("new")}
              className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 text-gray-500 transition-colors hover:border-gray-300 hover:bg-white hover:text-gray-900 dark:border-border dark:hover:bg-card dark:hover:text-gray-100"
            >
              <Plus className="h-5 w-5" aria-hidden />
              <span className="mt-1.5 text-xs font-semibold">Add package</span>
            </button>
          ) : null}
        </div>
      )}
      <BoothPackageDialog
        value={editing}
        currency={currency}
        onClose={() => setEditing(null)}
        onSave={async (data) => {
          if (editing === "new") await createBoothPackage(workspaceId, eventId, data);
          else if (editing) await updateBoothPackage(workspaceId, eventId, editing.id, data);
          toast.success("Package saved");
          await refresh();
        }}
      />
    </section>
  );
}

function BoothPackageDialog({
  value,
  currency,
  onClose,
  onSave,
}: {
  value: BoothPackage | "new" | null;
  currency: string;
  onClose: () => void;
  onSave: (data: BoothPackageInput) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [tier, setTier] = useState<ExhibitorTier>("exhibitor");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("");
  const [teamSize, setTeamSize] = useState("");
  const [description, setDescription] = useState("");
  const [includes, setIncludes] = useState("");
  const [saving, setSaving] = useState(false);
  const locked = value !== "new" && value !== null && value.sold > 0;

  useEffect(() => {
    if (value === null) return;
    const p = value === "new" ? null : value;
    setName(p?.name ?? "");
    setTier((p?.tier as ExhibitorTier) ?? "exhibitor");
    setPrice(p?.price_cents ? toMajor(p.price_cents, currency) : "");
    setQuantity(p?.quantity != null ? String(p.quantity) : "");
    setTeamSize(p?.team_size != null ? String(p.team_size) : "");
    setDescription(p?.description ?? "");
    setIncludes((p?.includes ?? []).join("\n"));
  }, [value, currency]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseMoney(price, currency);
    if (!name.trim()) return toast.error("Enter a name");
    if (cents === null) return toast.error("Enter a valid price");
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        tier,
        description,
        ...(locked ? {} : { price_cents: cents }),
        quantity: quantity ? Number(quantity) : null,
        team_size: teamSize ? Number(teamSize) : null,
        includes: includes.split("\n").map((l) => l.trim()).filter(Boolean),
      });
      onClose();
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Could not save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={value !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{value === "new" ? "Add booth package" : "Edit booth package"}</DialogTitle>
            <DialogDescription>Buyers become exhibitors at this tier and get exhibitor portal access.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="bp-name">Name</Label>
              <Input id="bp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gold booth" autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label>Tier</Label>
              <Select value={tier} onValueChange={(v) => setTier(v as ExhibitorTier)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIER_OPTIONS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bp-price">Price ({currency})</Label>
              <Input id="bp-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Free" disabled={locked} />
              {locked ? <p className="text-[11px] text-gray-500">Price is locked once a booth is booked.</p> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bp-qty">Booths available</Label>
              <Input id="bp-qty" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} placeholder="No limit" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bp-team">Booth staff included</Label>
              <Input id="bp-team" inputMode="numeric" value={teamSize} onChange={(e) => setTeamSize(e.target.value.replace(/\D/g, ""))} placeholder="Not stated" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="bp-includes">What&apos;s included</Label>
              <Textarea id="bp-includes" rows={4} value={includes} onChange={(e) => setIncludes(e.target.value)} placeholder={"3×3 m booth\n2 exhibitor passes\nLogo on the event page"} />
              <p className="text-[11px] text-gray-500">One item per line.</p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="bp-desc">Description</Label>
              <Textarea id="bp-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
