// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";

/**
 * Typeahead search for platform Event Directory entries.
 * Uses GET /v1/platform/event-directory/?search=
 */
export function DirectoryEntrySearch({
  valueId,
  selectedLabel,
  onSelect,
  onClear,
  placeholder = "Search directory by name, location, industry…",
  className,
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(
    valueId && selectedLabel
      ? { id: valueId, name: selectedLabel }
      : valueId
        ? { id: valueId, name: selectedLabel || valueId }
        : null,
  );
  const rootRef = useRef(null);
  const debounceRef = useRef(null);

  useEffect(() => {
    if (!valueId) {
      setSelected(null);
      return;
    }
    if (selected?.id === valueId && selected?.name && selected.name !== valueId) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const entry = await apiClient.getEventDirectoryEntry(valueId);
        if (!cancelled && entry?.id) {
          setSelected({
            id: entry.id,
            name: entry.name,
            location: entry.location,
            status: entry.status,
            event_url: entry.event_url,
          });
        }
      } catch {
        if (!cancelled) {
          setSelected({ id: valueId, name: selectedLabel || valueId });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueId]);

  useEffect(() => {
    const onDoc = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const runSearch = async (q) => {
    const trimmed = (q || "").trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiClient.listEventDirectoryEntries({
        search: trimmed,
        status: "published",
      });
      const rows = Array.isArray(data) ? data : data?.results || [];
      setResults(rows);
      setOpen(true);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const onQueryChange = (next) => {
    setQuery(next);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (next.trim().length < 2) {
      setResults([]);
      setOpen(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    debounceRef.current = setTimeout(() => runSearch(next), 280);
  };

  const pick = (entry) => {
    setSelected({
      id: entry.id,
      name: entry.name,
      location: entry.location,
      status: entry.status,
      event_url: entry.event_url,
    });
    setQuery("");
    setResults([]);
    setOpen(false);
    onSelect?.(entry);
  };

  const clear = () => {
    setSelected(null);
    setQuery("");
    setResults([]);
    onClear?.();
  };

  if (selected?.id) {
    return (
      <div className={cn("mt-1", className)}>
        <div className="flex items-start justify-between gap-2 rounded-md border border-gray-300 bg-white px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-gray-900">
              {selected.name}
            </p>
            <p className="truncate text-xs text-gray-500">
              {[selected.location, selected.status].filter(Boolean).join(" · ") ||
                selected.id}
            </p>
          </div>
          <button
            type="button"
            className="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            aria-label="Clear directory entry"
            onClick={clear}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className={cn("relative mt-1", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onFocus={() => {
            if (results.length) setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full rounded-md border border-gray-300 bg-white py-2 pl-8 pr-9 text-sm"
          autoComplete="off"
        />
        {loading ? (
          <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-gray-400" />
        ) : null}
      </div>
      {open && (results.length > 0 || query.trim().length >= 2) ? (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-md border border-gray-200 bg-white py-1 shadow-lg">
          {results.length === 0 && !loading ? (
            <li className="px-3 py-2 text-xs text-gray-500">No matches</li>
          ) : (
            results.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="flex w-full flex-col items-start px-3 py-2 text-left hover:bg-violet-50"
                  onClick={() => pick(row)}
                >
                  <span className="text-sm font-medium text-gray-900">
                    {row.name}
                  </span>
                  <span className="text-xs text-gray-500">
                    {[row.location, row.industry, row.status]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
