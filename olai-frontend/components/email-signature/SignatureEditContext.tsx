import {
  createContext,
  useContext,
  useRef,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export type SignatureFieldKey =
  | "fullName"
  | "designation"
  | "companyName"
  | "phone"
  | "email"
  | "website"
  | "websiteLabel"
  | "address"
  | "tagline"
  | "tagline2"
  | "photoUrl"
  | "logoUrl"
  | "qrUrl";

export interface SignatureEditContextValue {
  editable: boolean;
  activeField?: string | null;
  cursorIndex?: number | null;
  onSelectField?: (fieldKey: SignatureFieldKey) => void;
  onChangeField?: (fieldKey: SignatureFieldKey, value: string) => void;
  onSelectMedia?: (mediaKey: "photoUrl" | "logoUrl" | "qrUrl") => void;
}

export const SignatureEditContext = createContext<SignatureEditContextValue>({
  editable: false,
});

export function useSignatureEdit() {
  return useContext(SignatureEditContext);
}

function placeCaretAtEnd(el: HTMLElement) {
  el.focus();
  if (
    typeof window.getSelection !== "undefined" &&
    typeof document.createRange !== "undefined"
  ) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }
}

export function EditableSignatureText({
  field,
  value,
  fallback = "",
  style,
  className,
  as: Tag = "span",
  multiline = false,
  wrap = false,
  children,
}: {
  field: SignatureFieldKey;
  value?: string;
  fallback?: string;
  style?: CSSProperties;
  className?: string;
  as?: "p" | "span" | "div" | "h1" | "h2" | "h3";
  multiline?: boolean;
  /** Let long single-line text wrap within its box (Enter still ends editing). */
  wrap?: boolean;
  children?: ReactNode;
}) {
  const { editable, activeField, onSelectField, onChangeField } =
    useSignatureEdit();
  const text =
    value !== undefined && value !== null && value !== "" ? value : fallback;
  const isActive = activeField === field;
  const elementRef = useRef<HTMLElement | null>(null);
  const isTypingRef = useRef(false);

  useEffect(() => {
    if (!editable) return;
    const el = elementRef.current;
    if (el && !isTypingRef.current) {
      if (el.textContent !== (text || "")) {
        el.textContent = text || "";
      }
    }
  }, [text, editable]);

  if (!editable) {
    return (
      <Tag style={style} className={className}>
        {children ?? text}
      </Tag>
    );
  }

  return (
    <Tag
      style={{
        ...style,
        cursor: "text",
        boxShadow: isActive ? "0 0 0 1.5px #2563eb" : undefined,
        borderRadius: "3px",
        padding: "0 2px",
        outline: "none",
        backgroundColor: isActive ? "rgba(37, 99, 235, 0.04)" : "transparent",
        transition: "box-shadow 0.15s ease",
        minWidth: "16px",
        display: style?.display || (Tag === "span" ? "inline-block" : "block"),
        // Wrapping text needs a definite width to wrap against.
        width: wrap ? "100%" : "fit-content",
        maxWidth: "100%",
        verticalAlign: Tag === "span" ? "middle" : undefined,
      }}
      className={cn(
        "transition-all duration-150 hover:shadow-[0_0_0_1px_rgba(37,99,235,0.4)] focus:outline-none",
        className,
      )}
      onClick={(e) => {
        e.stopPropagation();
        onSelectField?.(field);
        if (
          elementRef.current &&
          document.activeElement !== elementRef.current
        ) {
          placeCaretAtEnd(elementRef.current);
        }
      }}
    >
      <span
        ref={(node: HTMLElement | null) => {
          elementRef.current = node;
          if (
            node &&
            !isTypingRef.current &&
            node.textContent !== (text || "")
          ) {
            node.textContent = text || "";
          }
        }}
        contentEditable
        suppressContentEditableWarning
        title="Click to edit field"
        style={{
          outline: "none",
          minWidth: text ? undefined : "8px",
          display: wrap ? "block" : "inline-block",
          whiteSpace: multiline ? "pre-wrap" : wrap ? "normal" : "nowrap",
          overflowWrap: wrap ? "anywhere" : undefined,
          maxWidth: "100%",
          cursor: "text",
        }}
        onFocus={(e) => {
          e.stopPropagation();
          isTypingRef.current = true;
          onSelectField?.(field);
        }}
        onInput={(e) => {
          isTypingRef.current = true;
          const next = e.currentTarget.textContent || "";
          onChangeField?.(field, next);
        }}
        onBlur={(e) => {
          isTypingRef.current = false;
          const next = e.currentTarget.textContent || "";
          onChangeField?.(field, next);
        }}
        onKeyDown={(e) => {
          if (!multiline && e.key === "Enter") {
            e.preventDefault();
            (e.currentTarget as HTMLElement).blur();
          }
        }}
      />
    </Tag>
  );
}

export function EditableSignatureMedia({
  field,
  children,
  style,
  className,
}: {
  field: "photoUrl" | "logoUrl" | "qrUrl";
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
}) {
  const { editable, activeField, onSelectField, onSelectMedia } =
    useSignatureEdit();
  const isActive = activeField === field;

  if (!editable) {
    return (
      <div style={style} className={className}>
        {children}
      </div>
    );
  }

  return (
    <div
      style={{
        ...style,
        cursor: "pointer",
        boxShadow: isActive ? "0 0 0 1.5px #2563eb" : undefined,
        borderRadius: style?.borderRadius || "6px",
        outline: "none",
        transition: "box-shadow 0.15s ease",
      }}
      className={cn(
        "transition-all duration-150 hover:shadow-[0_0_0_1.5px_rgba(37,99,235,0.4)]",
        className,
      )}
      title={`Click to change ${
        field === "photoUrl"
          ? "profile photo"
          : field === "logoUrl"
            ? "company logo"
            : "QR code"
      }`}
      onClick={(e) => {
        e.stopPropagation();
        onSelectField?.(field);
        onSelectMedia?.(field);
      }}
    >
      {children}
    </div>
  );
}
