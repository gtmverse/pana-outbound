// @ts-nocheck
import type { CSSProperties, ReactNode } from "react";
import EditableText from "@/components/social-cards/EditableText";
import { COLORS } from "../tokens";

const base: CSSProperties = {
  margin: "16px 0 0",
  maxWidth: 780,
  fontSize: 30,
  fontWeight: 500,
  lineHeight: 1.38,
  color: COLORS.inkMuted,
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

/** #36 Gray subhead under headline. */
export default function SubheadLight({
  children,
  value,
  fieldKey = "subheadline",
  editable,
  onChange,
  align = "left",
}: Props) {
  const style: CSSProperties = { ...base, textAlign: align, maxWidth: align === "center" ? 820 : 780 };
  if (editable && value != null) {
    return (
      <EditableText
        value={value}
        fieldKey={fieldKey}
        editable
        onChange={onChange}
        as="p"
        style={style}
      />
    );
  }
  return <p style={style}>{children ?? value}</p>;
}
