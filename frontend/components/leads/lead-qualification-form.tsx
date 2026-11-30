import { useState } from "react";
import { HiOutlineCheck, HiOutlineChevronDown } from "react-icons/hi2";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import toast from "react-hot-toast";
import {
  CUSTOMER_TYPE_OPTIONS,
  DEAL_BUDGET_OPTIONS,
  DECISION_ROLE_OPTIONS,
  INTEREST_LEVEL_OPTIONS,
  INTERESTED_IN_OPTIONS,
  MEETING_INTENT_OPTIONS,
  PURCHASE_TIMELINE_OPTIONS,
  labelForOption,
  normalizeInterestedIn,
  toggleInterestedInValue,
} from "@/lib/leadFieldOptions";
import {
  LeadFormSection,
  LeadFormSubheading,
  LEAD_FORM_LABEL_CLASS,
  leadFormInputClass,
  leadFormSelectButtonClass,
} from "@/components/leads/lead-form-ui";
import { cn } from "@/lib/utils";

function LeadFormSelect({
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label className={LEAD_FORM_LABEL_CLASS}>{label}</label>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={leadFormSelectButtonClass()}>
            <span className="truncate text-sm">
              {labelForOption(value, options, placeholder)}
            </span>
            <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-[var(--radix-dropdown-menu-trigger-width)]"
        >
          <DropdownMenuRadioGroup
            value={value || ""}
            onValueChange={onChange}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function LeadTypeTiles({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {INTEREST_LEVEL_OPTIONS.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              "flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-lg border px-2 py-3 text-sm font-medium transition-colors",
              selected
                ? "border-primary bg-primary/5 text-primary"
                : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
            )}
          >
            <span className="text-lg leading-none">{option.emoji}</span>
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function InterestedInTiles({
  value,
  onChange,
}: {
  value: string[] | string | null | undefined;
  onChange: (value: string[]) => void;
}) {
  const selected = normalizeInterestedIn(value);

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {INTERESTED_IN_OPTIONS.map((option) => {
        const isSelected = selected.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            onClick={() =>
              onChange(toggleInterestedInValue(selected, option.value))
            }
            className={cn(
              "flex min-h-[44px] items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
              isSelected
                ? "border-primary bg-primary/5 text-primary"
                : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
            )}
          >
            <span
              className={cn(
                "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                isSelected
                  ? "border-primary bg-primary text-white"
                  : "border-gray-300 bg-white",
              )}
            >
              {isSelected ? <HiOutlineCheck className="h-3 w-3" /> : null}
            </span>
            <span className="min-w-0 flex-1 leading-snug">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function LeadQualificationForm({ formData, updateFormData }) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <LeadFormSection
      title="Qualification"
      description="Qualify the lead to understand buying potential"
    >
      <div>
        <label className={LEAD_FORM_LABEL_CLASS}>Lead Type</label>
        <LeadTypeTiles
          value={formData.event_interest_level || ""}
          onChange={(value) => updateFormData({ event_interest_level: value })}
        />
      </div>

      <div>
        <label className={LEAD_FORM_LABEL_CLASS}>Interested In</label>
        <InterestedInTiles
          value={formData.interested_in}
          onChange={(value) => updateFormData({ interested_in: value })}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <LeadFormSelect
          label="Decision Role"
          value={formData.decision_role || ""}
          options={DECISION_ROLE_OPTIONS}
          placeholder="Select role"
          onChange={(value) =>
            updateFormData({
              decision_role: value,
              decision_maker: value === "decision_maker",
            })
          }
        />

        <LeadFormSelect
          label="Budget"
          value={formData.deal_budget_range || ""}
          options={DEAL_BUDGET_OPTIONS}
          placeholder="Select budget"
          onChange={(value) => updateFormData({ deal_budget_range: value })}
        />
      </div>

      <LeadFormSelect
        label="Timeline"
        value={formData.purchase_timeline || ""}
        options={PURCHASE_TIMELINE_OPTIONS}
        placeholder="Select timeline"
        onChange={(value) => updateFormData({ purchase_timeline: value })}
      />

      <div>
        <label className={LEAD_FORM_LABEL_CLASS}>Lead Score</label>
        <input
          type="number"
          min="0"
          max="100"
          value={formData.lead_score ?? ""}
          onChange={(e) => {
            const value = e.target.value;
            if (value === "") {
              updateFormData({ lead_score: null });
              return;
            }
            const num = Number(value);
            if (num >= 0 && num <= 100) {
              updateFormData({ lead_score: num });
            } else {
              toast.error("Lead score must be between 0 and 100");
            }
          }}
          placeholder="Not set"
          className={leadFormInputClass()}
        />
      </div>

      <div>
        <button
          type="button"
          onClick={() => setShowAdvanced((open) => !open)}
          className="flex w-full items-center justify-between border-t border-gray-100 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500"
        >
          <span>Additional signals</span>
          <HiOutlineChevronDown
            className={cn(
              "h-4 w-4 transition-transform",
              showAdvanced && "rotate-180",
            )}
          />
        </button>

        {showAdvanced ? (
          <div className="mt-4 space-y-4">
            <LeadFormSubheading>Enrichment</LeadFormSubheading>

            <LeadFormSelect
              label="Meeting intent"
              value={formData.meeting_intent || ""}
              options={MEETING_INTENT_OPTIONS}
              placeholder="Select intent"
              onChange={(value) => updateFormData({ meeting_intent: value })}
            />

            <LeadFormSelect
              label="Customer type"
              value={formData.customer_type || ""}
              options={CUSTOMER_TYPE_OPTIONS}
              placeholder="Select type"
              onChange={(value) => updateFormData({ customer_type: value })}
            />

            <div>
              <label className={LEAD_FORM_LABEL_CLASS}>Department</label>
              <input
                type="text"
                value={formData.department || ""}
                onChange={(e) => updateFormData({ department: e.target.value })}
                placeholder="e.g. Sales, Marketing, Engineering"
                className={leadFormInputClass()}
              />
            </div>

            <div>
              <label className={LEAD_FORM_LABEL_CLASS}>Tech stack</label>
              <input
                type="text"
                value={formData.tech_stack || ""}
                onChange={(e) => updateFormData({ tech_stack: e.target.value })}
                placeholder="e.g. Salesforce, HubSpot, Snowflake"
                className={leadFormInputClass()}
              />
              <p className="mt-1.5 text-xs text-gray-400">
                Comma-separated tools or platforms
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </LeadFormSection>
  );
}
