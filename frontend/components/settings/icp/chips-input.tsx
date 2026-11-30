import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface ChipsInputProps {
  value: string[];
  onChange: (next: string[]) => void;
  options?: string[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  /** Allow values not present in options (Enter to add). */
  allowCustom?: boolean;
  /** Called as the user types, e.g. to search options on the server. */
  onQueryChange?: (query: string) => void;
  /**
   * Called before a value that isn't in `options` is added. Resolves to the value to
   * store (e.g. the saved or matched option's spelling), or null to add nothing.
   * Rejecting keeps the typed value.
   */
  onCreate?: (value: string) => Promise<string | null>;
  /** Options are loading (shows a spinner in the menu). */
  loading?: boolean;
}

/** Multi-value input: search suggested options or type and press Enter to add a custom value. */
export function ChipsInput({
  value,
  onChange,
  options = [],
  placeholder = "Search or add…",
  disabled,
  id,
  allowCustom = true,
  onQueryChange,
  onCreate,
  loading = false,
}: ChipsInputProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  // Async adds must append to the latest value, not the one captured when they started.
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const has = (v: string, list = value) => list.some((x) => x.toLowerCase() === v.toLowerCase());

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options
      .filter((o) => !has(o) && (!q || o.toLowerCase().includes(q)))
      .slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, query, value]);

  const trimmed = query.trim().replace(/\s+/g, " ");
  const exactOption = options.find((o) => o.toLowerCase() === trimmed.toLowerCase());
  const canAddCustom =
    allowCustom && trimmed.length > 0 && !has(trimmed) && !exactOption && !creating;

  const setQueryAndNotify = (q: string) => {
    setQuery(q);
    onQueryChange?.(q);
  };

  const append = (v: string) => {
    const s = v.trim();
    const current = valueRef.current;
    if (!s || has(s, current)) return;
    onChange([...current, s]);
  };

  const add = (v: string) => {
    append(v);
    setQueryAndNotify("");
    inputRef.current?.focus();
  };

  const addCustom = async (typed: string) => {
    if (!onCreate) return add(typed);
    setCreating(true);
    try {
      const saved = await onCreate(typed);
      if (saved !== null) append(saved || typed);
    } catch {
      // Still keep what the user typed; saving the ICP registers it on the server.
      append(typed);
    } finally {
      setCreating(false);
      setQueryAndNotify("");
      inputRef.current?.focus();
    }
  };

  const remove = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!trimmed || creating) return;
      if (exactOption) add(exactOption);
      else if (allowCustom && !has(trimmed)) void addCustom(trimmed);
    } else if (e.key === "Backspace" && !query && value.length) {
      remove(value.length - 1);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showMenu =
    open && !disabled && (suggestions.length > 0 || canAddCustom || creating || (loading && !!trimmed));

  return (
    <div
      className={cn(
        "relative flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-gray-200 bg-white p-1.5 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15",
        disabled && "cursor-not-allowed bg-gray-50 opacity-70",
      )}
      onClick={() => inputRef.current?.focus()}
    >
      {value.map((v, i) => (
        <span
          key={`${v}-${i}`}
          className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
        >
          {v}
          {!disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                remove(i);
              }}
              className="rounded-full text-primary/70 hover:text-primary"
              aria-label={`Remove ${v}`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      <input
        ref={inputRef}
        id={id}
        value={query}
        disabled={disabled}
        onChange={(e) => {
          setQueryAndNotify(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
        placeholder={value.length ? "" : placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={showMenu}
        aria-controls={listId}
        aria-busy={creating || loading}
        className="min-w-[120px] flex-1 border-0 bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-gray-400"
      />
      {showMenu && (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg"
        >
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(s)}
              className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-gray-50"
            >
              {s}
            </button>
          ))}
          {canAddCustom && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void addCustom(trimmed)}
              className="block w-full rounded-md px-3 py-2 text-left text-sm text-primary hover:bg-gray-50"
            >
              + Add “{trimmed}”
            </button>
          )}
          {(creating || (loading && !suggestions.length && !canAddCustom)) && (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-gray-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {creating ? "Adding…" : "Searching…"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
