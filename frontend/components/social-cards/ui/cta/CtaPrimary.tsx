// @ts-nocheck
import type { CSSProperties } from "react";
import EditableText from "@/components/social-cards/EditableText";
import { COLORS, shadeHex } from "../tokens";

type Props = {
  label: string;
  accent: string;
  large?: boolean;
  editable?: boolean;
  onChange?: (key: string, value: string) => void;
  style?: CSSProperties;
};

/** #46 Primary CTA button. */
export default function CtaPrimary({
  label,
  accent,
  large = false,
  editable,
  onChange,
  style,
}: Props) {
  const base: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: large ? "22px 52px" : "20px 44px",
    borderRadius: 14,
    background: `linear-gradient(180deg, ${accent} 0%, ${shadeHex(accent, -16)} 100%)`,
    color: COLORS.white,
    fontSize: large ? 28 : 26,
    fontWeight: 700,
    letterSpacing: "-0.01em",
    boxShadow: `0 10px 28px ${accent}59, 0 2px 6px rgba(0,0,0,0.14)`,
    alignSelf: "flex-start",
    ...style,
  };

  if (editable && onChange) {
    return (
      <EditableText
        value={label}
        fieldKey="cta_label"
        editable
        onChange={onChange}
        as="span"
        style={base}
      />
    );
  }

  return <div style={base}>{label}</div>;
}
