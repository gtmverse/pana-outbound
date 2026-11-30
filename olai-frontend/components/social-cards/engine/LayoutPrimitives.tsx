// @ts-nocheck
import type { CSSProperties, ReactNode } from "react";

type StackProps = {
  direction?: "column" | "row";
  gap?: number | string;
  align?: CSSProperties["alignItems"];
  justify?: CSSProperties["justifyContent"];
  padding?: string | number;
  wrap?: boolean;
  fill?: boolean;
  children?: ReactNode;
  style?: CSSProperties;
};

export function Stack({
  direction = "column",
  gap = 0,
  align,
  justify,
  padding,
  wrap,
  fill,
  children,
  style,
}: StackProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: direction,
        gap: typeof gap === "number" ? gap : gap,
        alignItems: align,
        justifyContent: justify,
        padding,
        flexWrap: wrap ? "wrap" : undefined,
        flex: fill ? 1 : undefined,
        width: fill ? "100%" : undefined,
        height: fill ? "100%" : undefined,
        position: fill ? "relative" : undefined,
        zIndex: fill ? 2 : undefined,
        boxSizing: "border-box",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

type LayerProps = {
  fill?: boolean;
  children?: ReactNode;
  style?: CSSProperties;
};

export function Layer({ fill, children, style }: LayerProps) {
  return (
    <div
      style={{
        position: "relative",
        width: fill ? "100%" : undefined,
        height: fill ? "100%" : undefined,
        flex: fill ? 1 : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

type SpacerProps = {
  flex?: number;
  height?: number | string;
  width?: number | string;
};

export function Spacer({ flex = 1, height, width }: SpacerProps) {
  return <div style={{ flex, height, width, minHeight: height ? undefined : 0 }} />;
}

type GridProps = {
  columns?: number;
  gap?: number | string;
  align?: CSSProperties["alignItems"];
  children?: ReactNode;
  style?: CSSProperties;
};

export function Grid({ columns = 2, gap = 16, align, children, style }: GridProps) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${columns}, 1fr)`,
        gap: typeof gap === "number" ? gap : gap,
        alignItems: align,
        ...style,
      }}
    >
      {children}
    </div>
  );
}
