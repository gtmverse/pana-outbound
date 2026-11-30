// @ts-nocheck
import { forwardRef } from "react";

import CompositionRenderer from "@/components/social-cards/engine/CompositionRenderer";
import { buildBindContext } from "@/components/social-cards/engine/bindResolver";
import { getExportDimensions, type SocialCardExportSize } from "@/lib/exportSocialCardPng";
import { isComposition } from "@/lib/social-cards/composition-types";
import type { Composition } from "@/lib/social-cards/composition-types";
import type {
  SocialCardBranding,
  SocialCardContent,
  SocialCardEventContext,
  SocialCardVariant,
} from "@/lib/social-cards/types";

type SocialCardRendererProps = {
  templateId: string;
  variant: SocialCardVariant;
  content: SocialCardContent;
  branding: SocialCardBranding;
  event: SocialCardEventContext;
  composition?: Composition | null;
  exportSize?: SocialCardExportSize;
  editable?: boolean;
  onContentChange?: (key: string, value: string) => void;
  onNodeEdit?: (nodeId: string, props: Record<string, unknown>) => void;
  scale?: number;
};

const SocialCardRenderer = forwardRef<HTMLDivElement, SocialCardRendererProps>(
  function SocialCardRenderer(
    {
      content,
      branding,
      event,
      composition,
      exportSize = "1080x1080",
      editable = false,
      onNodeEdit,
      scale = 1,
    },
    ref,
  ) {
    const { w, h } = getExportDimensions(exportSize);
    const bindContext = buildBindContext(event);

    if (!isComposition(composition)) {
      return (
        <div
          ref={ref}
          style={{
            width: w * scale,
            height: h * scale,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 24,
            background: "#f4f4f5",
            color: "#64748b",
            fontSize: 15,
            textAlign: "center",
            padding: 24,
            boxSizing: "border-box",
          }}
        >
          No composition data — regenerate this card to use the composition engine.
        </div>
      );
    }

    const comp = {
      ...composition,
      canvas: {
        ...composition.canvas,
        size: exportSize,
      },
    };
    const scaledW = w * scale;
    const scaledH = h * scale;
    return (
      <div
        ref={ref}
        style={{
          width: scaledW,
          height: scaledH,
          overflow: "hidden",
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: w,
            height: h,
            transform: scale !== 1 ? `scale(${scale})` : undefined,
            transformOrigin: "top left",
          }}
        >
          <CompositionRenderer
            composition={comp}
            bindContext={bindContext}
            editMode={editable}
            onNodeEdit={onNodeEdit}
          />
        </div>
      </div>
    );
  },
);

export default SocialCardRenderer;
