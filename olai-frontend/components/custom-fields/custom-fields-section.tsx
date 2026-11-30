// @ts-nocheck
import { Star, ChevronDown, Check, X } from "lucide-react";
import { useState } from "react";
import {
  LeadFormSection,
  LEAD_FORM_LABEL_CLASS,
  leadFormInputClass,
  leadFormSelectButtonClass,
} from "@/components/leads/lead-form-ui";

interface CustomFieldsSectionProps {
  fields: any[];
  customData: Record<string, any>;
  updateCustomData: (name: string, value: any) => void;
  errors?: Record<string, boolean>;
  compact?: boolean;
}

export function CustomFieldsSection({
  fields,
  customData,
  updateCustomData,
  errors = {},
  compact = false,
}: CustomFieldsSectionProps) {
  if (!fields || fields.length === 0) return null;
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);

  const inputClass = (fieldName: string) =>
    compact
      ? leadFormInputClass(!!errors[fieldName] || !!errors[`custom_${fieldName}`])
      : `w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all ${
          errors[fieldName] || errors[`custom_${fieldName}`]
            ? "border-red-500"
            : "border-gray-200"
        }`;

  const labelClass = compact
    ? LEAD_FORM_LABEL_CLASS
    : "block text-sm font-bold text-gray-700";

  const fieldsGrid = (
    <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${compact ? "" : "gap-6"}`}>
      {fields.map((field) => (
        <div
          key={field.id}
          className={`${
            field.type === "long_text" ? "sm:col-span-2" : ""
          } space-y-1.5`}
        >
          <label className={labelClass}>
            {field.label}{" "}
            {field.required && <span className="text-red-500">*</span>}
          </label>

          {field.type === "short_text" && (
            <input
              type="text"
              value={customData[field.name] || ""}
              onChange={(e) => updateCustomData(field.name, e.target.value)}
              placeholder={field.placeholder}
              className={inputClass(field.name)}
            />
          )}

          {field.type === "long_text" && (
            <textarea
              value={customData[field.name] || ""}
              onChange={(e) => updateCustomData(field.name, e.target.value)}
              placeholder={field.placeholder}
              rows={3}
              className={inputClass(field.name)}
            />
          )}

          {field.type === "number" && (
            <input
              type="number"
              value={customData[field.name] || ""}
              onChange={(e) => updateCustomData(field.name, e.target.value)}
              placeholder={field.placeholder}
              className={inputClass(field.name)}
            />
          )}

          {field.type === "single_select" && (
            <select
              value={customData[field.name] || ""}
              onChange={(e) => updateCustomData(field.name, e.target.value)}
              className={`${inputClass(field.name)} appearance-none bg-white`}
            >
              <option value="">Select option</option>
              {field.options?.map((opt, i) => (
                <option key={i} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          )}

          {field.type === "multi_select" && (
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenDropdown(
                    openDropdown === field.name ? null : field.name,
                  )
                }
                className={
                  compact
                    ? leadFormSelectButtonClass()
                    : `w-full min-h-[44px] px-4 py-2 border rounded-xl bg-white flex items-center justify-between gap-2 ${
                        errors[field.name] ? "border-red-500" : "border-gray-200"
                      }`
                }
              >
                <div className="flex flex-wrap gap-1.5 text-left">
                  {(customData[field.name] || []).length > 0 ? (
                    customData[field.name].map((item, idx) => (
                      <span
                        key={idx}
                        className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary"
                      >
                        <span>{item}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const current = customData[field.name] || [];
                            updateCustomData(
                              field.name,
                              current.filter((v) => v !== item),
                            );
                          }}
                          className="rounded-full p-0.5 transition"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))
                  ) : (
                    <span className="text-sm text-gray-400">
                      {field.placeholder || field.label}
                    </span>
                  )}
                </div>
                <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
              </button>

              {openDropdown === field.name && (
                <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-gray-200 bg-white p-1 shadow-lg">
                  {field.options?.map((option, idx) => {
                    const selected = (customData[field.name] || []).includes(
                      option,
                    );
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          const current = customData[field.name] || [];
                          const updated = selected
                            ? current.filter((v) => v !== option)
                            : [...current, option];
                          updateCustomData(field.name, updated);
                        }}
                        className="flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-sm transition hover:bg-gray-100"
                      >
                        <span>{option}</span>
                        {selected && (
                          <Check className="h-4 w-4 text-primary" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {field.type === "checkbox" && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id={`field-${field.id}`}
                checked={customData[field.name] || false}
                onChange={(e) =>
                  updateCustomData(field.name, e.target.checked)
                }
                className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-gray-200"
              />
              <label
                htmlFor={`field-${field.id}`}
                className="text-sm text-gray-600"
              >
                {field.placeholder || "Confirmed"}
              </label>
            </div>
          )}

          {field.type === "date" && (
            <input
              type="date"
              value={customData[field.name] || ""}
              onChange={(e) => updateCustomData(field.name, e.target.value)}
              className={inputClass(field.name)}
            />
          )}

          {field.type === "rating" && (
            <div className="flex gap-1 pt-0.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => updateCustomData(field.name, star)}
                  className={`p-0.5 transition-all ${
                    (customData[field.name] || 0) >= star
                      ? "scale-105 text-primary"
                      : "text-gray-300 hover:text-orange-200"
                  }`}
                >
                  <Star className="h-5 w-5 fill-current" />
                </button>
              ))}
            </div>
          )}

          {["url", "email", "phone"].includes(field.type) && (
            <input
              type={field.type === "phone" ? "tel" : field.type}
              value={customData[field.name] || ""}
              onChange={(e) => updateCustomData(field.name, e.target.value)}
              placeholder={field.placeholder}
              className={inputClass(field.name)}
            />
          )}

          {(errors[field.name] || errors[`custom_${field.name}`]) && (
            <p className="mt-1 text-xs font-medium text-red-500">
              This field is required
            </p>
          )}
        </div>
      ))}
    </div>
  );

  if (compact) {
    return (
      <LeadFormSection
        title="Custom Information"
        description="Additional workspace-specific fields"
      >
        {fieldsGrid}
      </LeadFormSection>
    );
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-gray-100 pb-4">
        <h3 className="text-xl font-bold text-gray-900">Custom Information</h3>
        <p className="mt-1 text-sm text-gray-500">
          Additional workspace-specific fields
        </p>
      </div>
      {fieldsGrid}
    </div>
  );
}
