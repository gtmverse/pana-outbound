// @ts-nocheck
import type { CSSProperties, ReactNode } from "react";
import { accentGradientWash } from "@/lib/social-cards/accentGradient";
import type { Composition, CompositionNode } from "@/lib/social-cards/composition-types";
import { canvasDimensions } from "@/lib/social-cards/composition-types";
import type { BindContext } from "@/lib/social-cards/composition-types";
import { componentRegistry } from "../catalog/registry";
import { resolveProps } from "./bindResolver";
import { Grid, Layer, Spacer, Stack } from "./LayoutPrimitives";
import { CARD_FONT } from "../ui/tokens";
import { resolveFontFamily } from "../catalog/withStyleProps";

type Props = {
  composition: Composition;
  bindContext: BindContext;
  scale?: number;
  editMode?: boolean;
  onNodeEdit?: (nodeId: string, props: Record<string, unknown>) => void;
};

function resolveAssets(
  props: Record<string, unknown>,
  assets: Composition["assets"],
): Record<string, unknown> {
  const out = { ...props };
  for (const [key, val] of Object.entries(out)) {
    if (typeof val === "string" && val.startsWith("$asset:")) {
      const assetId = val.replace("$asset:", "");
      out[key] = assets?.[assetId]?.url ?? "";
    }
  }
  return out;
}

function absoluteAssetUrl(url: string): string {
  if (!url) return "";
  if (url.startsWith("http") || url.startsWith("data:")) return url;
  if (url.startsWith("/") && typeof window !== "undefined") {
    return `${window.location.origin}${url}`;
  }
  return url;
}

/** Paint dark cinematic / dark-gradient background on card root for dark template previews. */
function resolveRootCinematicStyle(
  composition: Composition,
  tree?: CompositionNode,
): CSSProperties {
  if (!tree) return {};

  const walk = (node: CompositionNode): CSSProperties | null => {
    if (node.component === "BgCinematicDark") {
      const accent = String(node.props?.accent ?? composition.theme?.accent ?? "#7c3aed");
      return {
        background: `linear-gradient(180deg, #0a0f1e 0%, #0f172a 50%, #0c1222 100%)`,
        color: accent,
      };
    }
    if (node.component === "BgDarkGradient") {
      const accent = String(node.props?.accent ?? composition.theme?.accent ?? "#7c3aed");
      return {
        background: `linear-gradient(165deg, #0a0f1e 0%, #0f172a 45%, #1e1b4b 100%)`,
        boxShadow: `inset 0 -120px 120px -80px ${accent}33`,
        color: accent,
      };
    }
    if (node.component === "BgMeshGradient") {
      const accent = String(node.props?.accent ?? composition.theme?.accent ?? "#7c3aed");
      return {
        background: `
          radial-gradient(at 20% 30%, ${accent}44 0%, transparent 50%),
          radial-gradient(at 80% 20%, #3b82f633 0%, transparent 45%),
          radial-gradient(at 60% 80%, #ec489933 0%, transparent 50%),
          #f8fafc
        `,
        color: accent,
      };
    }
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found) return found;
    }
    return null;
  };

  return walk(tree) ?? {};
}

/** Paint solid fill on the card root so previews/exports always show flat backgrounds. */
function resolveRootSolidStyle(
  composition: Composition,
  tree?: CompositionNode,
): CSSProperties {
  if (!tree) return {};

  const walk = (node: CompositionNode): CSSProperties | null => {
    if (node.component === "BgSolidColor") {
      const fill = String(node.props?.backgroundColor ?? composition.canvas?.backgroundColor ?? "#ffffff");
      return { backgroundColor: fill };
    }
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found) return found;
    }
    return null;
  };

  return walk(tree) ?? {};
}

/** Paint accent gradient on the card root so previews/exports always show the wash. */
function resolveRootGradientStyle(
  composition: Composition,
  tree?: CompositionNode,
): CSSProperties {
  if (!tree) return {};

  const walk = (node: CompositionNode): CSSProperties | null => {
    if (node.component === "BgAccentGradient") {
      const raw = node.props ?? {};
      const accent = String(raw.accent ?? composition.theme?.accent ?? "#7c3aed");
      const strong = raw.strong === true || raw.variant === "bold";
      return { background: accentGradientWash(accent, strong) };
    }
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found) return found;
    }
    return null;
  };

  return walk(tree) ?? {};
}

/** Paint crowd photo on the card root so scaled previews always show the background. */
function resolveRootPhotoStyle(
  composition: Composition,
  tree?: CompositionNode,
): CSSProperties {
  if (!tree) return {};

  const walk = (node: CompositionNode): CSSProperties | null => {
    if (node.component === "BgPhotoFullBleed") {
      const rawProps = node.props ?? {};
      let src = rawProps.src;
      if (typeof src === "string" && src.startsWith("$asset:")) {
        const assetId = src.replace("$asset:", "");
        src = composition.assets?.[assetId]?.url ?? "";
      }
      const url = absoluteAssetUrl(String(src || ""));
      if (!url || url.includes("networking-default")) return null;
      const position = String(rawProps.objectPosition ?? "center 62%");
      return {
        backgroundImage: `url("${url}")`,
        backgroundSize: "cover",
        backgroundPosition: position,
        backgroundRepeat: "no-repeat",
      };
    }
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found) return found;
    }
    return null;
  };

  return walk(tree) ?? {};
}

export default function CompositionRenderer({
  composition,
  bindContext,
  scale = 1,
  editMode,
  onNodeEdit,
}: Props) {
  const { w, h } = canvasDimensions(composition.canvas.size);
  const themeFont = composition.theme?.fontFamily ?? CARD_FONT;
  const rootPhotoStyle = resolveRootPhotoStyle(composition, composition.tree);
  const rootGradientStyle = resolveRootGradientStyle(composition, composition.tree);
  const rootSolidStyle = resolveRootSolidStyle(composition, composition.tree);
  const rootCinematicStyle = resolveRootCinematicStyle(composition, composition.tree);
  const rootBackgroundStyle = rootSolidStyle.backgroundColor
    ? rootSolidStyle
    : rootGradientStyle.background
      ? rootGradientStyle
      : rootCinematicStyle.background
        ? rootCinematicStyle
        : {};

  function renderNode(node: CompositionNode): React.ReactNode {
    const rawProps = node.props ?? {};
    let resolvedProps = resolveProps(rawProps, bindContext);
    resolvedProps = resolveAssets(resolvedProps, composition.assets);

    if (resolvedProps.fontFamily) {
      resolvedProps.fontFamily = resolveFontFamily(resolvedProps.fontFamily, themeFont);
    }

    if (node.type === "Stack") {
      return (
        <Stack key={node.id} {...(resolvedProps as object)}>
          {node.children?.map(renderNode)}
        </Stack>
      );
    }
    if (node.type === "Layer") {
      return (
        <Layer key={node.id} {...(resolvedProps as object)}>
          {node.children?.map(renderNode)}
        </Layer>
      );
    }
    if (node.type === "Spacer") {
      return <Spacer key={node.id} {...(resolvedProps as object)} />;
    }
    if (node.type === "Grid") {
      return (
        <Grid key={node.id} {...(resolvedProps as object)}>
          {node.children?.map(renderNode)}
        </Grid>
      );
    }

    const componentId = node.component;
    if (!componentId) return null;

    const Component = componentRegistry[componentId];
    if (!Component) {
      console.warn(`[CompositionRenderer] Unknown component: ${componentId}`);
      return null;
    }

    const element = <Component {...resolvedProps} />;

    const isBackground = componentId.startsWith("Bg");
    const wrapStyle = isBackground
      ? { position: "absolute" as const, inset: 0, pointerEvents: "none" as const }
      : undefined;

    if (editMode && onNodeEdit) {
      return (
        <div
          key={node.id}
          data-node-id={node.id}
          data-editable
          onClick={(e) => {
            e.stopPropagation();
            onNodeEdit(node.id, resolvedProps);
          }}
          style={{ cursor: "text", position: "relative", zIndex: 2 }}
        >
          {element}
        </div>
      );
    }

    return (
      <div key={node.id} style={wrapStyle}>
        {element}
      </div>
    );
  }

  return (
    <div
      data-social-card-export
      style={{
        width: w,
        height: h,
        borderRadius: composition.canvas.radius ?? 24,
        overflow: "hidden",
        position: "relative",
        backgroundColor:
          rootBackgroundStyle.backgroundColor ||
          rootBackgroundStyle.background ||
          rootPhotoStyle.backgroundImage
            ? undefined
            : composition.canvas.backgroundColor ?? "#ffffff",
        fontFamily: resolveFontFamily(themeFont, CARD_FONT),
        transform: scale !== 1 ? `scale(${scale})` : undefined,
        transformOrigin: "top left",
        ...rootBackgroundStyle,
        ...rootPhotoStyle,
      }}
    >
      <div style={{ position: "relative", width: "100%", height: "100%" }}>
        {renderNode(composition.tree)}
      </div>
    </div>
  );
}
