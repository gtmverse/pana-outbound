// @ts-nocheck
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

type EditableTextProps = {
  value: string;
  fieldKey: string;
  editable?: boolean;
  onChange?: (key: string, value: string) => void;
  className?: string;
  style?: CSSProperties;
  as?: "h1" | "h2" | "p" | "span";
};

export default function EditableText({
  value,
  fieldKey,
  editable = false,
  onChange,
  className,
  style,
  as = "p",
}: EditableTextProps) {
  const ref = useRef<HTMLElement>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (ref.current && !focused && ref.current.textContent !== value) {
      ref.current.textContent = value;
    }
  }, [value, focused]);

  const Tag = as;

  if (!editable) {
    return (
      <Tag className={className} style={style}>
        {value}
      </Tag>
    );
  }

  return (
    <Tag
      ref={ref as any}
      contentEditable
      suppressContentEditableWarning
      className={cn(className, "outline-none rounded-sm")}
      style={{
        ...style,
        boxShadow: focused ? "0 0 0 2px rgba(124,58,237,0.5)" : undefined,
      }}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        setFocused(false);
        const next = (e.currentTarget.textContent || "").trim();
        if (next !== value) onChange?.(fieldKey, next);
      }}
    >
      {value}
    </Tag>
  );
}
