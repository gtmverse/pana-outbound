// @ts-nocheck
import type { CSSProperties, ReactNode } from "react";
import EditableText from "@/components/social-cards/EditableText";
import { COLORS } from "../tokens";

const base: CSSProperties = {
  margin: "32px 0 0",
  maxWidth: 900,
  fontSize: 60,
  fontWeight: 800,
  lineHeight: 1.06,
  letterSpacing: "-0.035em",
  color: COLORS.ink,
  textAlign: "left",
};

type Props = {
  children?: ReactNode;
  value?: string;
  fieldKey?: string;
  editable?: boolean;
  onChange?: (key: string, value: string) => void;
  align?: "left" | "center";
};

/** #31 Large dark headline — networking / light layouts. */
export default function HeadlineHeroLight({
  children,
  value,
  fieldKey = "headline",
  editable,
  onChange,
  align = "left",
}: Props) {
  const style: CSSProperties = { ...base, textAlign: align, maxWidth: align === "center" ? 920 : 900 };
  if (editable && value != null) {
    return (
      <EditableText
        value={value}
        fieldKey={fieldKey}
        editable
        onChange={onChange}
        as="h1"
        style={style}
      />
    );
  }
  return <h1 style={style}>{children ?? value}</h1>;
}
