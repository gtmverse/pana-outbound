import { Info } from "lucide-react";
import * as Switch from "@radix-ui/react-switch";

interface FieldConfig {
  key: string;
  label: string;
}

const AVAILABLE_FIELDS: FieldConfig[] = [
  { key: "full_name", label: "Full Name" },
  { key: "designation", label: "Designation" },
  { key: "company_name", label: "Company Name" },
  { key: "location", label: "Location" },
  { key: "bio", label: "Bio" },
  { key: "phone_number", label: "Phone Number" },
  { key: "work_email", label: "Work Email" },
  { key: "website", label: "Website" },
  { key: "address", label: "Address" },
  { key: "social_links", label: "Social Links" },
];

interface FieldConfigurationTabProps {
  enabledFields: string[];
  requiredFields: string[];
  onChange: (enabled: string[], required: string[]) => void;
}

export default function FieldConfigurationTab({
  enabledFields,
  requiredFields,
  onChange,
}: FieldConfigurationTabProps) {
  const toggleEnabled = (key: string) => {
    let newEnabled = [...enabledFields];
    if (newEnabled.includes(key)) {
      newEnabled = newEnabled.filter((k) => k !== key);
    } else {
      newEnabled.push(key);
    }
    onChange(newEnabled, requiredFields);
  };

  const toggleRequired = (key: string) => {
    let newRequired = [...requiredFields];
    if (newRequired.includes(key)) {
      newRequired = newRequired.filter((k) => k !== key);
    } else {
      newRequired.push(key);
    }
    onChange(enabledFields, newRequired);
  };

  return (
    <div className="mx-auto max-w-md p-6">
      <h1 className="mb-2 text-2xl font-semibold text-gray-900">
        Configure Fields
      </h1>
      <p className="mb-6 text-sm text-gray-600">
        Enable or disable fields for this business card template.
      </p>

      <div className="mb-6 flex items-start gap-3 rounded-lg border border-primary/10 bg-primary/5 p-4">
        <Info className="h-5 w-5 flex-shrink-0 text-primary" />
        <p className="text-sm text-foreground">
          Enabled fields will appear in the form when adding a new user card.
        </p>
      </div>

      <div className="space-y-4">
        {AVAILABLE_FIELDS.map((field) => (
          <div
            key={field.key}
            className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-4"
          >
            <div className="flex flex-col">
              <span className="text-sm font-medium text-gray-900">
                {field.label}
              </span>
              <span className="text-xs text-gray-500">
                {enabledFields.includes(field.key) ? "Enabled" : "Disabled"}
              </span>
            </div>
            <div className="flex items-center gap-6">
              <div className="flex flex-col items-end gap-1">
                <span className="text-[10px] font-medium uppercase text-gray-400">
                  Required
                </span>
                <Switch.Root
                  checked={requiredFields.includes(field.key)}
                  onCheckedChange={() => toggleRequired(field.key)}
                  disabled={!enabledFields.includes(field.key)}
                  className={`relative h-6 w-11 rounded-full outline-none focus:ring-2 focus:ring-ring/30 disabled:opacity-30 transition-colors ${
                    requiredFields.includes(field.key)
                      ? "bg-primary"
                      : "bg-gray-200"
                  }`}
                >
                  <Switch.Thumb className="block h-4 w-4 translate-x-1 rounded-full bg-white transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-6" />
                </Switch.Root>
              </div>
              <div className="h-8 w-px bg-gray-100" />
              <div className="flex flex-col items-end gap-1">
                <span className="text-[10px] font-medium uppercase text-gray-400">
                  Visible
                </span>
                <Switch.Root
                  checked={enabledFields.includes(field.key)}
                  onCheckedChange={() => toggleEnabled(field.key)}
                  className={`relative h-6 w-11 rounded-full outline-none focus:ring-2 focus:ring-green-500/20 transition-colors ${
                    enabledFields.includes(field.key)
                      ? "bg-green-500"
                      : "bg-gray-200"
                  }`}
                >
                  <Switch.Thumb className="block h-4 w-4 translate-x-1 rounded-full bg-white transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-6" />
                </Switch.Root>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
