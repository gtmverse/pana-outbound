import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { HiOutlineChevronDown } from "react-icons/hi2";
import {
  COMPANY_SIZE_OPTIONS,
  REVENUE_OPTIONS,
} from "@/lib/leadFieldOptions";
import {
  LeadFormSection,
  LEAD_FORM_LABEL_CLASS,
  leadFormInputClass,
  leadFormSelectButtonClass,
} from "@/components/leads/lead-form-ui";

interface LeadCompanyFormProps {
  formData: any;
  updateFormData: (updates: any) => void;
  errors?: Record<string, boolean>;
}

export function LeadCompanyForm({
  formData,
  updateFormData,
  errors = {},
}: LeadCompanyFormProps) {
  const selectedCompanySize = COMPANY_SIZE_OPTIONS.find(
    (opt) => opt.value === formData.company_size,
  );
  const selectedRevenue = REVENUE_OPTIONS.find(
    (opt) => opt.value === formData.annual_revenue,
  );

  return (
    <LeadFormSection
      title="Company Details"
      description="Firmographics and revenue"
    >
      <div>
        <label className={LEAD_FORM_LABEL_CLASS}>
          Company Name <span className="text-red-500">*</span>
        </label>
        <input
          type="text"
          value={formData.company}
          onChange={(e) => updateFormData({ company: e.target.value })}
          placeholder="Enter company name"
          className={leadFormInputClass(!!errors.company)}
        />
      </div>

      <div>
        <label className={LEAD_FORM_LABEL_CLASS}>Company Size</label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={leadFormSelectButtonClass()}>
              <span className="truncate text-sm">
                {selectedCompanySize
                  ? selectedCompanySize.label
                  : "Select company size"}
              </span>
              <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
            <DropdownMenuRadioGroup
              value={formData.company_size || ""}
              onValueChange={(value) => updateFormData({ company_size: value })}
            >
              {COMPANY_SIZE_OPTIONS.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={option.value}>
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div>
        <label className={LEAD_FORM_LABEL_CLASS}>Industry</label>
        <input
          type="text"
          value={formData.industry || ""}
          onChange={(e) => updateFormData({ industry: e.target.value })}
          placeholder="e.g., SaaS, Healthcare, Finance"
          className={leadFormInputClass()}
        />
      </div>

      <div>
        <label className={LEAD_FORM_LABEL_CLASS}>Annual Revenue</label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={leadFormSelectButtonClass()}>
              <span className="truncate text-sm">
                {selectedRevenue
                  ? selectedRevenue.label
                  : "Select revenue range"}
              </span>
              <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
            <DropdownMenuRadioGroup
              value={formData.annual_revenue || ""}
              onValueChange={(value) =>
                updateFormData({ annual_revenue: value })
              }
            >
              {REVENUE_OPTIONS.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={option.value}>
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </LeadFormSection>
  );
}
