// event-management/fontend/components/onboarding/CompanyCreation.tsx
import { useState, useEffect } from "react";
import { ChevronRight } from "lucide-react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { onboardingService } from "@/lib/onboardingService";
import { Checkbox } from "@/components/ui/checkbox";

interface CompanyFormData {
  companyName: string;
  industry: string;
  companySizes: string[];
  targetRegion: string;
  website: string;
  jobTitle: string;
}

interface FormErrors {
  companyName?: string;
  industry?: string;
  companySizes?: string;
  targetRegion?: string;
  website?: string;
  jobTitle?: string;
  submit?: string;
}

interface CompanyCreationProps {
  onComplete: (data: CompanyFormData) => void;
  initialData?: Partial<CompanyFormData>;
  loading?: boolean;
  /** Company name was seeded at signup — show edit hint */
  companyNamePrefilled?: boolean;
}

/**
 * CompanyCreation Component
 *
 * First step in the onboarding flow for new users.
 * Collects company information and stores it locally.
 * Does NOT make API call - waits until final submission.
 */
export default function CompanyCreation({
  onComplete,
  initialData = {},
  loading = false,
  companyNamePrefilled = false,
}: CompanyCreationProps) {
  const [formData, setFormData] = useState<CompanyFormData>({
    companyName: initialData.companyName || "",
    industry: initialData.industry || "",
    companySizes: initialData.companySizes || [],
    targetRegion: initialData.targetRegion || "",
    website: initialData.website || "",
    jobTitle: initialData.jobTitle || "",
  });

  useEffect(() => {
    if (!initialData || Object.keys(initialData).length === 0) return;
    setFormData((prev) => ({
      companyName: initialData.companyName ?? prev.companyName,
      industry: initialData.industry ?? prev.industry,
      companySizes: initialData.companySizes ?? prev.companySizes,
      targetRegion: initialData.targetRegion ?? prev.targetRegion,
      website: initialData.website ?? prev.website,
      jobTitle: initialData.jobTitle ?? prev.jobTitle,
    }));
  }, [
    initialData.companyName,
    initialData.industry,
    initialData.companySizes,
    initialData.targetRegion,
    initialData.website,
    initialData.jobTitle,
  ]);

  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data: options } = useSWR("onboarding-options", () =>
    apiClient.getOnboardingOptions()
  );
  const industries = options?.industries ?? [];
  const companySizes = options?.company_sizes ?? [];
  const targetRegions = options?.target_regions ?? [];
  const roles = options?.roles ?? [];

  /**
   * Handle input changes
   */
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    // Clear error for this field when user starts typing
    if (errors[name]) {
      setErrors((prev) => ({
        ...prev,
        [name]: "",
      }));
    }
  };

  const handleCompanySizeToggle = (size: string) => {
    setFormData((prev) => ({
      ...prev,
      companySizes: prev.companySizes.includes(size)
        ? prev.companySizes.filter((s) => s !== size)
        : [...prev.companySizes, size],
    }));

    if (errors.companySizes) {
      setErrors((prev) => ({
        ...prev,
        companySizes: "",
      }));
    }
  };

  /**
   * Validate form data
   */
  const validateForm = () => {
    const newErrors: FormErrors = {};

    if (!formData.companyName.trim()) {
      newErrors.companyName = "Company name is required";
    }

    if (!formData.industry) {
      newErrors.industry = "Please select an industry";
    }

    if (formData.companySizes.length === 0) {
      newErrors.companySizes = "Please select at least one company size";
    }

    if (!formData.targetRegion) {
      newErrors.targetRegion = "Please select target region";
    }

    if (!formData.jobTitle) {
      newErrors.jobTitle = "Please select your job title"; // Added validation
    }

    // Optional website validation
    if (formData.website && !isValidUrl(formData.website)) {
      newErrors.website =
        "Please enter a valid URL (e.g., https://example.com)";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  /**
   * Validate URL format
   */
  const isValidUrl = (url) => {
    try {
      new URL(url);
      return true;
    } catch {
      return false;
    }
  };

  /**
   * Handle form submission - Save to local state, don't call API yet
   */
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);

    try {
      // Store company data in onboarding service (local storage)
      // This does NOT make an API call yet
      await onboardingService.submitCompanyStep({
        ...formData,
        jobTitle: formData.jobTitle,
      });

      // Call parent callback to proceed to next step
      onComplete(formData);
    } catch (error) {
      console.error("Error saving company data:", error);
      setErrors({
        submit:
          error.message || "Failed to save company data. Please try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="bg-white flex gap-10 items-center justify-center min-h-screen"
      style={{ alignItems: "flex-start" }}
    >
      {/* Left Side - Branding & Info */}
      <div className="flex-1 flex flex-col gap-8 min-w-[390px] p-5">
        <div
          className="flex flex-col gap-8 items-start justify-end overflow-hidden pl-8 pt-8 rounded-2xl min-h-[600px]"
          style={{
            background:
              "linear-gradient(180deg, #F7EAD3 -88.58%, rgba(247, 234, 211, 0.00) 100%)",
          }}
        >
          {/* Logo */}
          <div className="flex gap-1 items-center px-2 py-1 rounded-lg">
            <div className="relative w-[186px] h-auto flex items-center justify-center">
              <img
                src="/images/pana-space.svg"
                alt="pana.space Logo"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          {/* Preview Image */}
          <div className="flex flex-col items-start rounded-[32px] w-full">
            <div className="h-[500px] relative w-full overflow-hidden">
              <img
                src="/images/company-details.png"
                alt="Company Details Dashboard Preview"
                className="w-full h-auto object-fill"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right Side - Form */}
      <div className="flex-1 flex flex-col gap-8 items-start min-w-[390px] px-8 py-8 rounded-2xl overflow-y-auto max-h-screen">
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-12 items-start w-full px-16 h-full justify-between"
        >
          {/* Form Content */}
          <div className="flex flex-col gap-12 items-start w-full">
            {/* Form Header */}
            <div className="flex flex-col gap-3 items-start justify-center w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Tell us about your company
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                Just a few quick details to set up your workspace.
              </p>
            </div>

            {/* Form Fields */}
            <div className="flex flex-col gap-4 w-full">
              {/* Company Name */}
              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="companyName"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Company Name <span className="text-[#f60e0e]">*</span>
                </label>
                <div
                  className={`border border-solid flex items-center p-4 rounded-lg w-full ${errors.companyName ? "border-[#f60e0e]" : "border-[#e5e7eb]"
                    }`}
                >
                  <input
                    id="companyName"
                    name="companyName"
                    type="text"
                    placeholder="Enter company name"
                    value={formData.companyName}
                    onChange={handleChange}
                    disabled={isSubmitting || loading}
                    autoFocus
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  />
                </div>
                {errors.companyName && (
                  <p className="text-sm text-[#f60e0e]">{errors.companyName}</p>
                )}
                {companyNamePrefilled && !errors.companyName ? (
                  <p className="text-xs text-[#6f6f6f]">
                    From signup — you can edit this and complete the rest below
                  </p>
                ) : null}
              </div>

              {/* Job Title - Moved from ProfileSetup */}
              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="jobTitle"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Your Job Title <span className="text-[#f60e0e]">*</span>
                </label>
                <div
                  className={`border border-solid flex items-center p-4 rounded-lg w-full ${errors.jobTitle ? "border-[#f60e0e]" : "border-[#e5e7eb]"
                    }`}
                >
                  <select
                    id="jobTitle"
                    name="jobTitle"
                    value={formData.jobTitle}
                    onChange={handleChange}
                    disabled={isSubmitting || loading}
                    className="appearance-none border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  >
                    <option value="">Select your job title</option>
                    {roles.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </div>
                {errors.jobTitle && (
                  <p className="text-sm text-[#f60e0e]">{errors.jobTitle}</p>
                )}
              </div>

              {/* Industry */}
              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="industry"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Industry <span className="text-[#f60e0e]">*</span>
                </label>
                <div
                  className={`border border-solid flex items-center p-4 rounded-lg w-full ${errors.industry ? "border-[#f60e0e]" : "border-[#e5e7eb]"
                    }`}
                >
                  <select
                    id="industry"
                    name="industry"
                    value={formData.industry}
                    onChange={handleChange}
                    disabled={isSubmitting || loading}
                    className="appearance-none border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  >
                    <option value="">Select an industry</option>
                    {industries.map((industry) => (
                      <option key={industry} value={industry}>
                        {industry}
                      </option>
                    ))}
                  </select>
                </div>
                {errors.industry && (
                  <p className="text-sm text-[#f60e0e]">{errors.industry}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="targetRegion"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Target Region <span className="text-[#f60e0e]">*</span>
                </label>

                <div
                  className={`border border-solid flex items-center p-4 rounded-lg w-full ${errors.targetRegion
                      ? "border-[#f60e0e]"
                      : "border-[#e5e7eb]"
                    }`}
                >
                  <select
                    id="targetRegion"
                    name="targetRegion"
                    value={formData.targetRegion}
                    onChange={handleChange}
                    disabled={isSubmitting || loading}
                    className="appearance-none border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  >
                    <option value="">Select target region</option>

                    {targetRegions.map((region) => (
                      <option key={region} value={region}>
                        {region}
                      </option>
                    ))}
                  </select>
                </div>

                {errors.targetRegion && (
                  <p className="text-sm text-[#f60e0e]">
                    {errors.targetRegion}
                  </p>
                )}
              </div>

              {/* Company Size */}
              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Company Size <span className="">( Multi select )</span>
                </label>

                <div className="flex flex-col gap-3">
                  {companySizes.map((size) => (
                    <label
                      key={size}
                      className="flex items-center gap-3 border border-[#e5e7eb] rounded-lg px-4 py-3 cursor-pointer"
                    >
                      <Checkbox
                        checked={formData.companySizes.includes(size)}
                        onCheckedChange={() => handleCompanySizeToggle(size)}
                        disabled={isSubmitting || loading}
                      />

                      <span className="text-sm text-[#1a1a1a]">
                        {size}
                      </span>
                    </label>
                  ))}
                </div>

                {errors.companySizes && (
                  <p className="text-sm text-[#f60e0e]">
                    {errors.companySizes}
                  </p>
                )}
              </div>

              {/* Website */}
              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="website"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Website
                </label>
                <div
                  className={`border border-solid flex items-center p-4 rounded-lg w-full ${errors.website ? "border-[#f60e0e]" : "border-[#e5e7eb]"
                    }`}
                >
                  <input
                    id="website"
                    name="website"
                    type="url"
                    placeholder="www.company.com"
                    value={formData.website}
                    onChange={handleChange}
                    disabled={isSubmitting || loading}
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  />
                </div>
                {errors.website && (
                  <p className="text-sm text-[#f60e0e]">{errors.website}</p>
                )}
              </div>

              {/* Submit Error */}
              {errors.submit && (
                <div className="rounded-lg border border-[#f60e0e]/40 bg-[#f60e0e]/10 px-3 py-2 text-sm text-[#f60e0e]">
                  {errors.submit}
                </div>
              )}
            </div>
          </div>

          {/* Submit Button */}
          <div className="flex gap-10 items-center justify-end w-full">
            <button
              type="submit"
              disabled={isSubmitting || loading}
              className="flex-1 bg-[#ff5400] flex gap-1 items-center justify-center px-4 py-3 rounded-lg hover:bg-[#e64d00] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              <span className="font-medium text-white text-sm pl-2">
                {isSubmitting || loading ? "Saving..." : "Continue"}
              </span>
              <ChevronRight className="w-4 h-4 text-white" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
