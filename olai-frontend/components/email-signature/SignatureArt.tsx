import type { ReactNode } from "react";
import type { SignatureContent } from "@/lib/emailSignatureLayouts";
import { brixLayoutById } from "@/lib/emailSignatureLayouts";
import {
  DEFAULT_SIGNATURE_PALETTE,
  signaturePaletteById,
  type SignaturePaletteTokens,
} from "@/lib/signaturePalettes";
import type { SignatureBanner, SignatureBannerColors } from "@/lib/signatureBanners";
import { BrixSignatureArt } from "@/components/email-signature/BrixSignatureArt";
import { SignatureBannerArt } from "@/components/email-signature/SignatureBannerArt";
import {
  SignatureEditContext,
  type SignatureFieldKey,
} from "@/components/email-signature/SignatureEditContext";
import { cn } from "@/lib/utils";

export interface SignatureRenderOptions {
  palette?: SignaturePaletteTokens;
  banner?: SignatureBanner | null;
  bannerHeadline?: string;
  bannerSubline?: string;
  bannerDetail?: string;
  bannerCta?: string;
  bannerLink?: string;
  bannerColors?: SignatureBannerColors | null;
  editable?: boolean;
  activeField?: string | null;
  cursorIndex?: number | null;
  onSelectField?: (fieldKey: SignatureFieldKey) => void;
  onChangeField?: (fieldKey: SignatureFieldKey, value: string) => void;
  onSelectMedia?: (mediaKey: "photoUrl" | "logoUrl" | "qrUrl") => void;
}

export function SignatureArt({
  layoutId,
  content,
  options = {},
}: {
  layoutId: string;
  content: SignatureContent;
  options?: SignatureRenderOptions;
}) {
  const config = brixLayoutById(layoutId);
  const palette =
    options.palette ||
    signaturePaletteById(config?.defaultPaletteId).colors ||
    DEFAULT_SIGNATURE_PALETTE.colors;
  const body: ReactNode = (
    <BrixSignatureArt config={config} content={content} palette={palette} />
  );

  return (
    <SignatureEditContext.Provider
      value={{
        editable: Boolean(options.editable),
        activeField: options.activeField,
        cursorIndex: options.cursorIndex,
        onSelectField: options.onSelectField,
        onChangeField: options.onChangeField,
        onSelectMedia: options.onSelectMedia,
      }}
    >
      <div
        className={cn(
          "inline-block text-left",
          options.editable ? "select-text" : "pointer-events-none select-none",
        )}
      >
        {body}
        {options.banner ? (
          <div className="mt-3">
            <SignatureBannerArt
              banner={options.banner}
              headline={options.bannerHeadline}
              subline={options.bannerSubline}
              detail={options.bannerDetail}
              cta={options.bannerCta}
              link={options.bannerLink || content.websiteHref}
              colors={options.bannerColors}
              interactive={false}
            />
          </div>
        ) : null}
      </div>
    </SignatureEditContext.Provider>
  );
}

export function SignatureFrame({
  layoutId,
  content,
  width,
  height,
  options,
}: {
  layoutId: string;
  content: SignatureContent;
  width: number;
  height: number;
  options?: SignatureRenderOptions;
}) {
  const scale = width / 560;
  const extra = options?.banner ? (options.banner.height + 12) * scale : 0;
  return (
    <div className="overflow-hidden pointer-events-none select-none" style={{ width, height: height * scale + extra }}>
      <div
        style={{
          width: 560,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        <SignatureArt layoutId={layoutId} content={content} options={options} />
      </div>
    </div>
  );
}
