// event-management/frontend/components/onboarding/GoalsSetup.tsx
import { useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { Checkbox } from "@/components/ui/checkbox";

export interface GoalsFormData {
  primaryGoals: string[];
  averageDealSize: string;
  eventBudget: string;
  targetRegion?: string;
}

interface FormErrors {
  primaryGoals?: string;
  averageDealSize?: string;
  targetRegion?: string;
}

interface GoalsSetupProps {
  onComplete: (data: GoalsFormData) => void;
  onBack: () => void;
  initialData?: Partial<GoalsFormData>;
  loading?: boolean;
}

export default function GoalsSetup({
  onComplete,
  onBack,
  initialData = {},
  loading = false,
}: GoalsSetupProps) {
  const [formData, setFormData] = useState<GoalsFormData>({
    primaryGoals: initialData.primaryGoals || [],
    averageDealSize: initialData.averageDealSize || "",
    eventBudget: initialData.eventBudget || "",
    targetRegion: initialData.targetRegion || "",
  });

  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data: options } = useSWR("onboarding-options", () =>
    apiClient.getOnboardingOptions(),
  );

  const primaryGoals = options?.primary_goals ?? [];
  const targetRegions = options?.target_regions ?? [];

  const toggleGoal = (goal: string) => {
    setFormData((prev) => ({
      ...prev,
      primaryGoals: prev.primaryGoals.includes(goal)
        ? prev.primaryGoals.filter((g) => g !== goal)
        : [...prev.primaryGoals, goal],
    }));

    if (errors.primaryGoals) {
      setErrors((prev) => ({
        ...prev,
        primaryGoals: "",
      }));
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    if (errors[name]) {
      setErrors((prev) => ({
        ...prev,
        [name]: "",
      }));
    }
  };

  const preventNegative = (e) => {
    if (e.key === "-" || e.key === "e" || e.key === "E") {
      e.preventDefault();
    }
  };

  const validateForm = () => {
    const newErrors: FormErrors = {};

    if (formData.primaryGoals.length === 0) {
      newErrors.primaryGoals = "Please select at least one primary goal";
    }

    if (!formData.averageDealSize) {
      newErrors.averageDealSize = "Average deal size is required";
    }

    if (!formData.targetRegion) {
      newErrors.targetRegion = "Target region is required";
    }

    setErrors(newErrors);

    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);

    try {
      onComplete(formData);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white flex gap-10 items-center justify-center min-h-screen">
      <div className="flex-1 flex flex-col gap-8 min-w-[390px] p-5">
        <div
          className="flex flex-col gap-8 items-start justify-end overflow-hidden pl-8 pt-8 rounded-2xl min-h-[600px]"
          style={{
            background:
              "linear-gradient(180deg, #F7EAD3 -88.58%, rgba(247, 234, 211, 0.00) 100%)",
          }}
        >
          <div className="flex gap-1 items-center px-2 py-1 rounded-lg">
            <div className="relative w-[186px] h-auto flex items-center justify-center">
              <img
                src="/images/pana-space.svg"
                alt="pana.space Logo"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          <div className="flex flex-col items-start rounded-[32px] w-full">
            <div className="h-[500px] relative w-full overflow-hidden">
              <img
                src="/images/company-details.png"
                alt="Goals Setup"
                className="w-full h-auto object-fill"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col gap-8 items-start min-w-[390px] px-8 py-8 rounded-2xl overflow-y-auto max-h-screen">
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-12 items-start w-full px-16 min-h-full justify-between"
        >
          <div className="flex flex-col gap-12 items-start w-full">
            <div className="flex flex-col gap-3 items-start justify-center w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Your Goals
              </h2>

              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                What do you want to achieve?
              </p>
            </div>

            <div className="flex flex-col gap-8 w-full">
              <div className="flex flex-col gap-2 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Primary Goals <span className="">( Multi select )</span>
                </label>

                <div className="flex flex-col gap-3">
                  {primaryGoals.map((goal) => (
                    <label
                      key={goal}
                      className="flex items-center gap-3 border border-[#e5e7eb] rounded-lg px-4 py-3 cursor-pointer"
                    >
                      <Checkbox
                        checked={formData.primaryGoals.includes(goal)}
                        onCheckedChange={() => toggleGoal(goal)}
                        disabled={loading || isSubmitting}
                      />

                      <span className="text-sm text-[#1a1a1a]">{goal}</span>
                    </label>
                  ))}
                </div>

                {errors.primaryGoals && (
                  <p className="text-sm">{errors.primaryGoals}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="targetRegion"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Target Region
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

              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Average Deal Size
                </label>

                <div className="border border-[#e5e7eb] flex items-center p-4 rounded-lg w-full">
                  <input
                    type="number"
                    name="averageDealSize"
                    placeholder="e.g. $10,000"
                    min={0}
                    onKeyDown={preventNegative}
                    value={formData.averageDealSize}
                    onChange={handleChange}
                    disabled={loading || isSubmitting}
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none bg-transparent"
                  />
                </div>

                {errors.averageDealSize && (
                  <p className="text-sm text-[#f60e0e]">
                    {errors.averageDealSize}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Event Budget (Optional)
                </label>

                <div className="border border-[#e5e7eb] flex items-center p-4 rounded-lg w-full">
                  <input
                    type="number"
                    name="eventBudget"
                    placeholder="e.g. $5,000"
                    min={0}
                    onKeyDown={preventNegative}
                    value={formData.eventBudget}
                    onChange={handleChange}
                    disabled={loading || isSubmitting}
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none bg-transparent"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="sticky bottom-0 bg-white pt-4 flex items-center justify-between w-full">
            <button
              type="button"
              onClick={onBack}
              className="border border-[#e5e7eb] flex items-center gap-2 px-4 py-3 rounded-lg"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <button
              type="submit"
              disabled={loading || isSubmitting}
              className="bg-[#ff5400] flex gap-1 items-center justify-center px-6 py-3 rounded-lg hover:bg-[#e64d00] disabled:opacity-50 transition-all"
            >
              <span className="font-medium text-white text-sm pl-2">
                {loading || isSubmitting
                  ? "Setting up workspace..."
                  : "Continue"}
              </span>

              {loading || isSubmitting ? (
                <Loader2 className="w-4 h-4 text-white animate-spin" />
              ) : (
                <ChevronRight className="w-4 h-4 text-white" />
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
