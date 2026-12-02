import { useEffect, useRef, useState } from "react";
import { HiOutlinePencil } from "react-icons/hi2";
import { cn } from "@/lib/utils";

interface EventRecordMultilineProps {
  value: string;
  canEdit?: boolean;
  isEmpty?: boolean;
  emptyLabel?: string;
  onSave?: (value: string) => Promise<void>;
}

export default function EventRecordMultiline({
  value,
  canEdit = false,
  isEmpty = false,
  emptyLabel = "Not set",
  onSave,
}: EventRecordMultilineProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (editing) textareaRef.current?.focus();
  }, [editing]);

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

  if (editing) {
    return (
      <div className="space-y-2">
        <textarea
          ref={textareaRef}
          value={draft}
          rows={3}
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
          className="w-full resize-y rounded-md border border-gray-200 px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-300 focus:ring-2 focus:ring-gray-100"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setDraft(value);
              setEditing(false);
            }}
            className="rounded-md px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void commit()}
            className="rounded-md bg-gray-900 px-2 py-1 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-60"
          >
            Save
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="group/multiline flex min-w-0 items-start gap-1">
      <p
        className={cn(
          "min-w-0 flex-1 whitespace-pre-wrap break-words text-sm",
          isEmpty ? "italic text-gray-400" : "text-gray-900",
        )}
      >
        {isEmpty ? emptyLabel : value}
      </p>
      {canEdit ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mt-0.5 shrink-0 rounded p-0.5 text-gray-400 opacity-0 transition-opacity hover:bg-gray-100 hover:text-gray-600 group-hover/multiline:opacity-100"
          aria-label="Edit"
        >
          <HiOutlinePencil className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}
