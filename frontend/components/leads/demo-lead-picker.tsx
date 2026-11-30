"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import apiClient from "@/lib/apiClient";

export type DemoLeadSuggestion = {
  id: string;
  display_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  company?: string;
  person?: string | null;
};

function leadDisplayName(lead: DemoLeadSuggestion): string {
  return (
    lead.display_name ||
    [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
    lead.email ||
    "Unknown"
  );
}

interface DemoLeadPickerProps {
  workspaceId: string;
  leadName: string;
  leadEmail: string;
  company: string;
  selectedLeadId?: string | null;
  onChange: (fields: {
    lead_name: string;
    lead_email: string;
    company: string;
  }) => void;
  onSelectLead: (lead: DemoLeadSuggestion | null) => void;
}

function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <Label htmlFor={htmlFor} className="text-sm font-medium text-gray-900">
      {children}
    </Label>
  );
}

export function DemoLeadPicker({
  workspaceId,
  leadName,
  leadEmail,
  company,
  selectedLeadId,
  onChange,
  onSelectLead,
}: DemoLeadPickerProps) {
  const [results, setResults] = useState<DemoLeadSuggestion[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeField, setActiveField] = useState<"name" | "email" | null>(
    null,
  );
  const activeFieldRef = useRef<"name" | "email" | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const nameFieldRef = useRef<HTMLDivElement>(null);
  const emailFieldRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipSearchRef = useRef(false);
  const [dropdownTop, setDropdownTop] = useState(0);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchSuggestions = async (query: string, field?: "name" | "email") => {
    if (!workspaceId || query.trim().length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const response = await apiClient.get(`/v1/${workspaceId}/leads/`, {
        params: { search: query.trim(), page_size: 8, ordering: "display_name" },
      });
      const data = response?.results ?? response?.data ?? response;
      setResults(Array.isArray(data) ? data : []);
      setShowDropdown(true);
      const positionField = field || activeFieldRef.current;
      if (positionField) {
        updateDropdownPosition(positionField);
      }
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const scheduleSearch = (query: string, field: "name" | "email") => {
    if (skipSearchRef.current) {
      skipSearchRef.current = false;
      return;
    }
    activeFieldRef.current = field;
    setActiveField(field);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(
      () => fetchSuggestions(query, field),
      300,
    );
  };

  const updateDropdownPosition = (field: "name" | "email") => {
    const anchor = field === "name" ? nameFieldRef.current : emailFieldRef.current;
    const container = containerRef.current;
    if (!anchor || !container) return;
    const anchorRect = anchor.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    setDropdownTop(anchorRect.bottom - containerRect.top + 4);
  };

  const handleNameChange = (value: string) => {
    onSelectLead(null);
    onChange({ lead_name: value, lead_email: leadEmail, company });
    scheduleSearch(value, "name");
  };

  const handleEmailChange = (value: string) => {
    onSelectLead(null);
    onChange({ lead_name: leadName, lead_email: value, company });
    scheduleSearch(value, "email");
  };

  const handleCompanyChange = (value: string) => {
    onChange({ lead_name: leadName, lead_email: leadEmail, company: value });
  };

  const handleSelect = (lead: DemoLeadSuggestion) => {
    skipSearchRef.current = true;
    onSelectLead(lead);
    onChange({
      lead_name: leadDisplayName(lead),
      lead_email: lead.email || "",
      company: lead.company || "",
    });
    setShowDropdown(false);
    setResults([]);
  };

  const clearSelectedLead = () => {
    onSelectLead(null);
  };

  const dropdownVisible =
    showDropdown && activeField && results.length > 0 && !selectedLeadId;

  return (
    <div ref={containerRef} className="relative space-y-4">
      {selectedLeadId ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <span>
            Linked to lead: <span className="font-medium">{leadName}</span>
          </span>
          <button
            type="button"
            className="shrink-0 text-xs font-medium text-emerald-800 underline-offset-2 hover:underline"
            onClick={clearSelectedLead}
          >
            Clear
          </button>
        </div>
      ) : null}

      <div className="space-y-2" ref={nameFieldRef}>
        <FieldLabel htmlFor="demo-lead-name">Name</FieldLabel>
        <div className="relative">
          <Input
            id="demo-lead-name"
            value={leadName}
            onChange={(e) => handleNameChange(e.target.value)}
            onFocus={() => {
              activeFieldRef.current = "name";
              setActiveField("name");
              updateDropdownPosition("name");
              if (results.length > 0 && !selectedLeadId) setShowDropdown(true);
            }}
            placeholder="Jane Smith"
            className="h-10 border-gray-200 bg-white"
            autoComplete="off"
            required
          />
          {loading && activeField === "name" ? (
            <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" />
          ) : null}
        </div>
      </div>

      <div className="space-y-2" ref={emailFieldRef}>
        <FieldLabel htmlFor="demo-lead-email">Email</FieldLabel>
        <div className="relative">
          <Input
            id="demo-lead-email"
            type="email"
            value={leadEmail}
            onChange={(e) => handleEmailChange(e.target.value)}
            onFocus={() => {
              activeFieldRef.current = "email";
              setActiveField("email");
              updateDropdownPosition("email");
              if (results.length > 0 && !selectedLeadId) setShowDropdown(true);
            }}
            placeholder="jane@company.com"
            className="h-10 border-gray-200 bg-white"
            autoComplete="off"
            required
          />
          {loading && activeField === "email" ? (
            <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" />
          ) : null}
        </div>
      </div>

      {dropdownVisible ? (
        <ul
          className="absolute z-50 max-h-60 w-full overflow-auto rounded-md border border-gray-200 bg-white py-1 shadow-lg"
          style={{ top: dropdownTop }}
        >
          <li className="px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-gray-400">
            Workspace leads
          </li>
          {results.map((lead) => {
            const name = leadDisplayName(lead);
            return (
              <li key={lead.id}>
                <button
                  type="button"
                  className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-gray-50"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelect(lead)}
                >
                  <span className="truncate text-sm font-medium text-gray-900">
                    {name}
                  </span>
                  <span className="truncate text-xs text-gray-500">
                    {[lead.email, lead.company].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="space-y-2">
        <FieldLabel htmlFor="demo-company">Company</FieldLabel>
        <Input
          id="demo-company"
          value={company}
          onChange={(e) => handleCompanyChange(e.target.value)}
          placeholder="Acme Inc."
          className="h-10 border-gray-200 bg-white"
        />
      </div>
    </div>
  );
}
