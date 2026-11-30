import { SignatureFrame } from "@/components/email-signature/SignatureArt";
import {
  EMAIL_SIGNATURE_LAYOUTS,
  type SignatureContent,
} from "@/lib/emailSignatureLayouts";
import { SIGNATURE_GALLERY_SAMPLE } from "@/lib/signatureGallerySample";
import type { SignaturePaletteTokens } from "@/lib/signaturePalettes";
import { cn } from "@/lib/utils";

export function SignatureLayoutsPanel({
  layoutId,
  onSelect,
}: {
  layoutId: string;
  content: SignatureContent;
  palette?: SignaturePaletteTokens;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="space-y-6">
      <h2 className="text-base font-semibold tracking-tight text-gray-900">Layouts</h2>
      <div className="space-y-3 pb-2">
        {EMAIL_SIGNATURE_LAYOUTS.map((layout) => {
          const selected = layoutId === layout.id;
          return (
            <button
              key={layout.id}
              type="button"
              onClick={() => onSelect(layout.id)}
              className={cn(
                "w-full overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition",
                selected
                  ? "border-gray-900 ring-1 ring-gray-900"
                  : "border-gray-200 hover:border-gray-300",
              )}
            >
              <div className="flex min-h-[88px] items-center justify-center overflow-hidden bg-[#f6f3ee] px-3 py-4">
                <SignatureFrame
                  layoutId={layout.id}
                  content={SIGNATURE_GALLERY_SAMPLE}
                  width={336}
                  height={layout.height}
                />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-gray-100 px-3 py-2.5">
                <p className="truncate text-sm font-medium text-gray-900">{layout.name}</p>
                <span className="flex shrink-0">
                  {layout.swatches.map((color) => (
                    <span
                      key={color}
                      className="h-3 w-3 border border-black/10"
                      style={{ background: color }}
                    />
                  ))}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
