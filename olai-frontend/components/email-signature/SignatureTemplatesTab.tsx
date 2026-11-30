import { useMemo, useState, type ReactNode } from "react";
import { LayoutGrid } from "lucide-react";
import { SignatureFrame } from "@/components/email-signature/SignatureArt";
import { IndividualEmptyState } from "@/components/individual/IndividualWorkspacePage";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  EMAIL_SIGNATURE_LAYOUTS,
  type SignatureContent,
  type SignatureStyle,
} from "@/lib/emailSignatureLayouts";
import { SIGNATURE_GALLERY_SAMPLE } from "@/lib/signatureGallerySample";
import type { SignaturePaletteTokens } from "@/lib/signaturePalettes";

type LogoFilter = "logo" | "plain";

export function SignatureTemplatesTab({
  onUse,
}: {
  content?: SignatureContent;
  palette?: SignaturePaletteTokens;
  onUse: (layoutId: string) => void;
}) {
  const sample = SIGNATURE_GALLERY_SAMPLE;
  const [styles, setStyles] = useState<SignatureStyle[]>(["design", "minimalist"]);
  const [logos, setLogos] = useState<LogoFilter[]>(["logo", "plain"]);

  const layouts = useMemo(
    () =>
      EMAIL_SIGNATURE_LAYOUTS.filter((layout) => {
        if (!styles.includes(layout.style)) return false;
        const logoKey: LogoFilter = layout.hasLogo ? "logo" : "plain";
        return logos.includes(logoKey);
      }),
    [styles, logos],
  );

  function toggleStyle(style: SignatureStyle, checked: boolean) {
    setStyles((current) => {
      if (checked) return current.includes(style) ? current : [...current, style];
      const next = current.filter((s) => s !== style);
      return next.length ? next : [style];
    });
  }

  function toggleLogo(logo: LogoFilter, checked: boolean) {
    setLogos((current) => {
      if (checked) return current.includes(logo) ? current : [...current, logo];
      const next = current.filter((l) => l !== logo);
      return next.length ? next : [logo];
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-6 lg:flex-row lg:items-start">
      <aside className="w-full shrink-0 rounded-xl border border-gray-200 bg-gray-50/50 p-4 lg:sticky lg:top-14 lg:w-[240px] lg:self-start">
        <p className="text-sm font-semibold text-gray-900">Filters</p>
        <FilterBlock title="Style">
          <FilterCheck
            id="style-design"
            label="Design"
            checked={styles.includes("design")}
            onCheckedChange={(c) => toggleStyle("design", Boolean(c))}
          />
          <FilterCheck
            id="style-min"
            label="Minimalist"
            checked={styles.includes("minimalist")}
            onCheckedChange={(c) => toggleStyle("minimalist", Boolean(c))}
          />
        </FilterBlock>
        <FilterBlock title="Logo">
          <FilterCheck
            id="logo-yes"
            label="With logo"
            checked={logos.includes("logo")}
            onCheckedChange={(c) => toggleLogo("logo", Boolean(c))}
          />
          <FilterCheck
            id="logo-no"
            label="Without logo"
            checked={logos.includes("plain")}
            onCheckedChange={(c) => toggleLogo("plain", Boolean(c))}
          />
        </FilterBlock>
      </aside>

      <div className="min-w-0 flex-1">
        <p className="mb-4 text-sm text-gray-500">{layouts.length} layouts found</p>
        {layouts.length === 0 ? (
          <IndividualEmptyState
            icon={LayoutGrid}
            title="No layouts"
            description="Adjust filters to see layouts."
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {layouts.map((layout) => (
              <article
                key={layout.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white"
              >
                <button
                  type="button"
                  className="flex h-[176px] items-center justify-center bg-[#f6f4f1] px-5"
                  onClick={() => onUse(layout.id)}
                >
                  <SignatureFrame
                    layoutId={layout.id}
                    content={sample}
                    width={248}
                    height={layout.height}
                  />
                </button>
                <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900">{layout.name}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="flex shrink-0">
                        {layout.swatches.map((color) => (
                          <span
                            key={color}
                            className="h-3 w-3 border border-black/10"
                            style={{ background: color }}
                          />
                        ))}
                      </span>
                      <span className="text-[11px] text-gray-400">
                        {layout.swatches.length} colors
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 shrink-0 rounded-full px-3.5 text-xs"
                    onClick={() => onUse(layout.id)}
                  >
                    Use
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterBlock({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mt-4 border-t border-gray-200 pt-3 first:mt-3 first:border-t-0 first:pt-0">
      <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400">
        {title}
      </p>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function FilterCheck({
  id,
  label,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <Label htmlFor={id} className="cursor-pointer text-sm font-normal text-gray-700">
        {label}
      </Label>
    </div>
  );
}
