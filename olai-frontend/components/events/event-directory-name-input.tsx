import React, { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Loader2, Search } from "lucide-react";
import { suggestDirectoryEvents } from "@/lib/eventsService";
import { cn } from "@/lib/utils";

export type DirectorySuggestion = {
  id: string;
  name: string;
  location?: string;
  industry?: string;
  start_date?: string | null;
  city?: string;
  country?: string;
  logo_url?: string;
};

interface EventDirectoryNameInputProps {
  workspaceId?: string;
  value: string;
  onChange: (value: string) => void;
  onSelectEntry: (entry: DirectorySuggestion) => void;
  placeholder?: string;
  className?: string;
  id?: string;
  name?: string;
  required?: boolean;
  error?: boolean;
}

export function EventDirectoryNameInput({
  workspaceId,
  value,
  onChange,
  onSelectEntry,
  placeholder = "e.g. Annual Tech Summit",
  className,
  id = "name",
  name = "name",
  required,
  error,
}: EventDirectoryNameInputProps) {
  const [inputValue, setInputValue] = useState(value);
  const [results, setResults] = useState<DirectorySuggestion[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [loading, setLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setInputValue(value);
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchSuggestions = async (query: string) => {
    if (!workspaceId || query.trim().length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await suggestDirectoryEvents(workspaceId, query);
      setResults(res.results || []);
      setShowDropdown(true);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setInputValue(next);
    onChange(next);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchSuggestions(next), 300);
  };

  const handleSelect = (entry: DirectorySuggestion) => {
    setInputValue(entry.name);
    onChange(entry.name);
    setShowDropdown(false);
    onSelectEntry(entry);
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <div className="relative">
        {/* <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /> */}
        <Input
          id={id}
          name={name}
          value={inputValue}
          onChange={handleInputChange}
          onFocus={() => {
            if (results.length > 0) setShowDropdown(true);
          }}
          placeholder={placeholder}
          required={required}
          autoComplete="off"
          className={cn("h-9 pl-9", error && "border-red-500", className)}
        />
        {loading ? (
          <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" />
        ) : null}
      </div>

      {showDropdown && results.length > 0 ? (
        <ul className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border border-gray-200 bg-white py-1 shadow-lg">
          <li className="px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-gray-400">
            Curated directory
          </li>
          {results.map((entry) => {
            const location = [entry.city || entry.location, entry.country]
              .filter(Boolean)
              .join(", ");
            const dateLabel = entry.start_date
              ? new Date(entry.start_date).toLocaleDateString(undefined, {
                  month: "short",
                  year: "numeric",
                })
              : null;
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-gray-50"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelect(entry)}
                >
                  <span className="truncate text-sm font-medium text-gray-900">
                    {entry.name}
                  </span>
                  <span className="truncate text-xs text-gray-500">
                    {[dateLabel, location, entry.industry].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
