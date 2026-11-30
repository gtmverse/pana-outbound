import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  HiOutlineClipboardDocument,
  HiOutlinePencil,
} from "react-icons/hi2";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import { cn } from "@/lib/utils";

export const RECORD_LINK_TEXT_CLASS =
  "text-[#8061FF] hover:text-[#8061FF] hover:underline";

interface EditableRecordValueProps {
  value: string;
  copyValue?: string;
  canEdit?: boolean;
  onSave?: (value: string) => Promise<void>;
  isEmpty?: boolean;
  emptyLabel?: string;
  linkClassName?: string;
  asLink?: boolean;
  href?: string;
  prefix?: ReactNode;
}

export default function EditableRecordValue({
  value,
  copyValue,
  canEdit = false,
  onSave,
  isEmpty = false,
  emptyLabel = "Not set",
  linkClassName,
  asLink = false,
  href,
  prefix,
}: EditableRecordValueProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const textToCopy = (copyValue ?? value).trim();
  const showActions = !editing && !isEmpty && (canEdit || textToCopy);

  const commit = async () => {
    const next = draft.trim();
    if (!onSave || next === value.trim()) {
      setEditing(false);
      return;
    }
    try {
      setSaving(true);
      await onSave(next);
      setEditing(false);
    } catch {
      setDraft(value);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    setDraft(value);
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void commit();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            cancel();
          }
        }}
        className="w-full min-w-0 rounded-md border border-primary/40 bg-white px-2 py-1 text-sm text-gray-900 outline-none ring-2 ring-primary/10"
      />
    );
  }

  const display =
    isEmpty || !value.trim() ? (
      <span className="truncate text-sm italic text-gray-400">{emptyLabel}</span>
    ) : asLink && href ? (
      <a
        href={href}
        className={cn("truncate text-sm", RECORD_LINK_TEXT_CLASS, linkClassName)}
        title={value}
      >
        {value}
      </a>
    ) : (
      <span
        className={cn(
          "truncate text-sm text-gray-900",
          asLink && RECORD_LINK_TEXT_CLASS,
        )}
        title={value}
      >
        {value}
      </span>
    );

  return (
    <div
      className={cn(
        "group/value flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 transition-colors",
        showActions && "hover:border-gray-200 hover:bg-gray-50",
        canEdit && isEmpty && "hover:border-gray-200 hover:bg-gray-50",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {prefix}
        {display}
      </div>
      {showActions || (canEdit && isEmpty) ? (
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/value:opacity-100">
          {canEdit && onSave ? (
            <button
              type="button"
              className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label="Edit"
              onClick={() => {
                setDraft(isEmpty ? "" : value);
                setEditing(true);
              }}
            >
              <HiOutlinePencil className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {textToCopy ? (
            <button
              type="button"
              className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label="Copy"
              onClick={() => void copyTextToClipboard(textToCopy)}
            >
              <HiOutlineClipboardDocument className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
