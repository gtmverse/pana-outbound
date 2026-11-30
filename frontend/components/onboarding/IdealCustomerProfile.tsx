// event-management/frontend/components/onboarding/IdealCustomerProfile.tsx
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { Checkbox } from "@/components/ui/checkbox";

export interface ICPFormData {
    targetRoles: string[];
    targetCompanySizes: string[];
}

interface FormErrors {
    targetRoles?: string;
    targetCompanySizes?: string;
}

interface IdealCustomerProfileProps {
    onComplete: (data: ICPFormData) => void;
    onBack?: () => void;
    initialData?: Partial<ICPFormData>;
    loading?: boolean;
}

export default function IdealCustomerProfile({
    onComplete,
    onBack,
    initialData = {},
    loading = false,
}: IdealCustomerProfileProps) {
    const [formData, setFormData] = useState<ICPFormData>({
        targetRoles: initialData.targetRoles || [],
        targetCompanySizes: initialData.targetCompanySizes || [],
    });

    const [errors, setErrors] = useState<FormErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);

    const { data: options } = useSWR("onboarding-options", () =>
        apiClient.getOnboardingOptions()
    );

    const targetRoles = options?.target_roles ?? [];
    const targetCompanySizes = options?.target_company_sizes ?? [];

    const toggleRole = (role: string) => {
        setFormData((prev) => ({
            ...prev,
            targetRoles: prev.targetRoles.includes(role)
                ? prev.targetRoles.filter((r) => r !== role)
                : [...prev.targetRoles, role],
        }));

        if (errors.targetRoles) {
            setErrors((prev) => ({
                ...prev,
                targetRoles: "",
            }));
        }
    };

    const toggleCompanySize = (size: string) => {
        setFormData((prev) => ({
            ...prev,
            targetCompanySizes: prev.targetCompanySizes.includes(size)
                ? []
                : [size],
        }));
    };

    const validateForm = () => {
        const newErrors: FormErrors = {};

        if (formData.targetRoles.length === 0) {
            newErrors.targetRoles = "Please select at least one target role";
        }

        if (formData.targetCompanySizes.length === 0) {
            newErrors.targetCompanySizes =
                "Please select at least one target company size";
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
                                alt="Ideal Customer"
                                className="w-full h-auto object-fill"
                            />
                        </div>
                    </div>
                </div>
            </div>

            <div className="flex-1 flex flex-col gap-8 items-start w-[390px] px-8 py-8 rounded-2xl overflow-y-auto max-h-screen">
                <form
                    onSubmit={handleSubmit}
                    className="flex flex-col gap-12 items-start w-full px-16 min-h-full justify-between"
                >
                    <div className="flex flex-col gap-12 items-start w-full">
                        <div className="flex flex-col gap-3 items-start justify-center w-full">
                            <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                                Ideal Customer Profile
                            </h2>

                            <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                                Who are you trying to meet?
                            </p>
                        </div>

                        <div className="flex flex-col gap-8 w-full">
                            <div className="flex flex-col gap-2 w-full">
                                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                                    Target Roles <span className="">( Multi select )</span>
                                </label>

                                <div className="flex flex-wrap gap-3">
                                    {targetRoles.map((role) => (
                                        <label
                                            key={role}
                                            className="w-fit flex items-center gap-3 border border-[#e5e7eb] rounded-lg px-4 py-3 cursor-pointer"
                                        >
                                            <Checkbox
                                                checked={formData.targetRoles.includes(role)}
                                                onCheckedChange={() => toggleRole(role)}
                                                disabled={loading || isSubmitting}
                                            />

                                            <span className="text-sm text-[#1a1a1a]">
                                                {role}
                                            </span>
                                        </label>
                                    ))}
                                </div>

                                {errors.targetRoles && (
                                    <p className="text-sm text-[#f60e0e]">
                                        {errors.targetRoles}
                                    </p>
                                )}
                            </div>

                            <div className="flex flex-col gap-2 w-full">
                                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                                    Target Company Sizes
                                    <span className=""> ( Multi select )</span>
                                </label>

                                <div className="flex flex-wrap gap-3">
                                    {targetCompanySizes.map((size) => (
                                        <label
                                            key={size}
                                            className="w-fit flex items-center gap-3 border border-[#e5e7eb] rounded-lg px-4 py-3 cursor-pointer"
                                        >
                                            <Checkbox
                                                checked={formData.targetCompanySizes.includes(size)}
                                                onCheckedChange={() => toggleCompanySize(size)}
                                                disabled={loading || isSubmitting}
                                            />

                                            <span className="text-sm text-[#1a1a1a]">
                                                {size}
                                            </span>
                                        </label>
                                    ))}
                                </div>

                                {errors.targetCompanySizes && (
                                    <p className="text-sm text-[#f60e0e]">
                                        {errors.targetCompanySizes}
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="sticky bottom-0 bg-white pt-4 flex items-center justify-between w-full">
                        {onBack ? (
                            <button
                                type="button"
                                onClick={onBack}
                                className="border border-[#e5e7eb] flex items-center gap-2 px-4 py-3 rounded-lg"
                            >
                                <ChevronLeft className="w-4 h-4" />
                                <span>Back</span>
                            </button>
                        ) : (
                            <div />
                        )}

                        <button
                            type="submit"
                            disabled={loading || isSubmitting}
                            className="bg-[#ff5400] flex gap-1 items-center justify-center px-6 py-3 rounded-lg hover:bg-[#e64d00] disabled:opacity-50 transition-all"
                        >
                            <span className="font-medium text-white text-sm pl-2">
                                Continue
                            </span>

                            <ChevronRight className="w-4 h-4 text-white" />
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}