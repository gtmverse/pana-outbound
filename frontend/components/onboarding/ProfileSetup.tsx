// event-management/fontend/components/onboarding/ProfileSetup.tsx
import { useState, useRef, useEffect } from "react";
import { useSession } from "next-auth/react";
import { ChevronRight, ChevronLeft } from "lucide-react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { onboardingService } from "@/lib/onboardingService";

interface ProfileFormData {
  fullName: string;
  workEmail: string;
  role: string;
  photo: File | null;
}

interface FormErrors {
  fullName?: string;
  workEmail?: string;
  role?: string;
  photo?: string;
  submit?: string;
}

interface ProfileSetupProps {
  onComplete: (data: ProfileFormData) => void;
  onBack: () => void;
  initialData?: {
    fullName?: string;
    full_name?: string;
    workEmail?: string;
    work_email?: string;
    email?: string;
    role?: string;
    photo?: File | null;
    photoUrl?: string | null;
  };
  loading?: boolean;
}

/**
 * ProfileSetup Component
 *
 * Second step in the onboarding flow.
 * Collects personal profile information without making API calls.
 * Data is stored locally in onboardingService and submitted later.
 */
export default function ProfileSetup({
  onComplete,
  onBack,
  initialData = {},
  loading = false,
}: ProfileSetupProps) {
  const { data: session } = useSession();

  const [formData, setFormData] = useState<ProfileFormData>({
    fullName: initialData.fullName || initialData.full_name || "",
    workEmail:
      initialData.workEmail ||
      initialData.work_email ||
      initialData.email ||
      session?.user?.email ||
      "",
    role: initialData.role || "",
    photo: initialData.photo || null,
  });

  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(
    initialData.photoUrl || null,
  );
  const fileInputRef = useRef(null);

  const { data: options } = useSWR("onboarding-options", () =>
    apiClient.getOnboardingOptions()
  );
  const roles = options?.roles ?? [];

  // Update email from session when it becomes available
  useEffect(() => {
    if (session?.user?.email && !formData.workEmail) {
      setFormData((prev) => ({
        ...prev,
        workEmail: session.user.email,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  /**
   * Handle input changes
   */
  const handleChange = (e) => {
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

  /**
   * Handle photo upload
   */
  const handlePhotoChange = (e) => {
    const file = e.target.files[0];

    if (!file) return;

    // Validate file type
    const validTypes = [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/gif",
      "image/webp",
    ];
    if (!validTypes.includes(file.type)) {
      setErrors((prev) => ({
        ...prev,
        photo: "Please upload a valid image file (JPEG, PNG, GIF, or WebP)",
      }));
      return;
    }

    // Validate file size (max 5MB)
    const maxSize = 5 * 1024 * 1024; // 5MB in bytes
    if (file.size > maxSize) {
      setErrors((prev) => ({
        ...prev,
        photo: "Image size should be less than 5MB",
      }));
      return;
    }

    // Clear any previous errors
    setErrors((prev) => ({
      ...prev,
      photo: "",
    }));

    // Update form data
    setFormData((prev) => ({
      ...prev,
      photo: file,
    }));

    // Create preview
    const reader = new FileReader();
    reader.onloadend = () => {
      setPhotoPreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  /**
   * Remove photo
   */
  const handleRemovePhoto = () => {
    setFormData((prev) => ({
      ...prev,
      photo: null,
    }));
    setPhotoPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  /**
   * Trigger file input click
   */
  const handlePhotoClick = () => {
    fileInputRef.current?.click();
  };

  /**
   * Validate form data
   */
  const validateForm = () => {
    const newErrors: FormErrors = {};

    if (!formData.fullName.trim()) {
      newErrors.fullName = "Full name is required";
    }

    if (!formData.workEmail.trim()) {
      newErrors.workEmail = "Work email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.workEmail)) {
      newErrors.workEmail = "Please enter a valid email";
    }

    if (!formData.role) {
      newErrors.role = "Please select your role";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  /**
   * Handle form submission
   * Stores profile data in onboarding service (NOT API call)
   * Then calls parent callback to proceed to next step
   */
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);

    try {
      // Store profile data in onboarding service (LOCAL STORAGE ONLY)
      // This does NOT make any API calls
      await onboardingService.submitProfileStep({
        fullName: formData.fullName,
        workEmail: formData.workEmail,
        role: formData.role,
        photo: formData.photo,
      });

      // Call the parent's onComplete callback to proceed to next step
      await onComplete(formData);
    } catch (error) {
      console.error("Error saving profile:", error);
      setErrors({
        submit: error.message || "Failed to save profile. Please try again.",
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
                src="/images/create-your-profilescreen.png"
                alt="Create Your Profile Dashboard Preview"
                className="w-full h-auto object-fill"
              />
            </div>
          </div>
        </div>

        {/* Step Info - Outside Gradient */}
        <div className="flex flex-col gap-8 w-full">
          <div className="flex flex-col gap-2 w-full">
            <div className="flex flex-col gap-0 px-0 py-2 w-full">
              <p className="font-medium text-[#4a4a4a] text-base leading-[1.25]">
                Step - 2
              </p>
            </div>
            <div className="flex flex-col gap-3 w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Create Your Profile
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                Tell us a bit about yourself so your team recognizes you.
              </p>
            </div>
          </div>

          {/* Stepper */}
          <div className="flex gap-3 items-center justify-center w-full">
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#b2b2b2] h-1.5 rounded-2xl" />
          </div>
        </div>
      </div>

      {/* Right Side - Form */}
      <div className="flex-1 flex flex-col gap-8 items-start min-w-[390px] px-8 py-8 rounded-2xl overflow-y-auto">
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-12 items-start w-full px-16 h-full justify-between"
        >
          {/* Form Content */}
          <div className="flex flex-col gap-12 items-start w-full">
            {/* Form Header */}
            <div className="flex flex-col gap-3 items-start justify-center w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Set up your profile
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                So your team knows who you are
              </p>
            </div>

            {/* Form Fields */}
            <div className="flex flex-col gap-4 w-full">
              {/* Full Name */}
              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="fullName"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Full Name <span className="text-[#f60e0e]">*</span>
                </label>
                <div
                  className={`border border-solid flex items-center p-4 rounded-lg w-full ${
                    errors.fullName ? "border-[#f60e0e]" : "border-[#e5e7eb]"
                  }`}
                >
                  <input
                    id="fullName"
                    name="fullName"
                    type="text"
                    placeholder="Enter your full name"
                    value={formData.fullName}
                    onChange={handleChange}
                    disabled={isSubmitting || loading}
                    autoFocus
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  />
                </div>
                {errors.fullName && (
                  <p className="text-sm text-[#f60e0e]">{errors.fullName}</p>
                )}
              </div>

              {/* Role */}
              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="role"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Job Title <span className="text-[#f60e0e]">*</span>
                </label>
                <div
                  className={`border border-solid flex items-center p-4 rounded-lg w-full ${
                    errors.role ? "border-[#f60e0e]" : "border-[#e5e7eb]"
                  }`}
                >
                  <select
                    id="role"
                    name="role"
                    value={formData.role}
                    onChange={handleChange}
                    disabled={isSubmitting || loading}
                    className="appearance-none border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  >
                    <option value="">Select job tittle</option>
                    {roles.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </div>
                {errors.role && (
                  <p className="text-sm text-[#f60e0e]">{errors.role}</p>
                )}
              </div>

              {/* Work Email */}
              <div className="flex flex-col gap-1.5 w-full">
                <label
                  htmlFor="workEmail"
                  className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                >
                  Work Email <span className="text-[#f60e0e]">*</span>
                </label>
                <div
                  className={`border border-solid flex items-center p-4 rounded-lg w-full bg-gray-50 ${
                    errors.workEmail ? "border-[#f60e0e]" : "border-[#e5e7eb]"
                  }`}
                >
                  <input
                    id="workEmail"
                    name="workEmail"
                    type="email"
                    placeholder="you@company.com"
                    value={formData.workEmail}
                    onChange={handleChange}
                    disabled={true}
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] cursor-not-allowed bg-transparent"
                  />
                </div>
                <p className="text-xs text-[#6f6f6f]">
                  This email is from your account and cannot be changed here.
                </p>
                {errors.workEmail && (
                  <p className="text-sm text-[#f60e0e]">{errors.workEmail}</p>
                )}
              </div>

              {/* Photo Upload */}
              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Profile Picture{" "}
                  <span className="text-[#6f6f6f]">(optional)</span>
                </label>
                <div className="flex gap-2 items-center px-0 py-1 w-full">
                  {/* Photo Preview/Upload Icon */}
                  <div className="border border-[#e5e7eb] border-solid flex items-center p-1 rounded-full">
                    <div className="flex items-center justify-center w-8 h-8">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/jpg,image/png,image/gif,image/webp"
                        onChange={handlePhotoChange}
                        className="hidden"
                        disabled={isSubmitting || loading}
                      />
                      {photoPreview ? (
                        <img
                          src={photoPreview}
                          alt="Profile preview"
                          className="w-8 h-8 rounded-full object-cover"
                        />
                      ) : (
                        <svg
                          className="w-4 h-4 text-[#6f6f6f]"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                          />
                        </svg>
                      )}
                    </div>
                  </div>

                  {/* Upload Button */}
                  <button
                    type="button"
                    onClick={handlePhotoClick}
                    disabled={isSubmitting || loading}
                    className="flex gap-2 items-center justify-center px-4 py-2 rounded border-0 bg-transparent hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <p className="font-medium leading-[1.45] text-[#6f6f6f] text-sm">
                      Upload Photo
                    </p>
                  </button>
                </div>
                <p className="font-normal leading-[1.45] text-[#6f6f6f] text-xs w-full whitespace-pre-wrap">
                  JPG, PNG, GIF or WebP, Max 5MB.
                </p>
                {errors.photo && (
                  <p className="text-sm text-[#f60e0e]">{errors.photo}</p>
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

          {/* Action Buttons */}
          <div className="flex gap-10 items-center justify-between w-full">
            <button
              type="button"
              onClick={onBack}
              disabled={isSubmitting || loading}
              className="border border-[#e5e7eb] border-solid flex gap-1 items-center justify-center px-4 py-3 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              <ChevronLeft className="w-4 h-4 text-[#4a4a4a]" />
              <span className="font-medium text-[#4a4a4a] text-sm">Back</span>
            </button>
            <button
              type="submit"
              disabled={isSubmitting || loading}
              className="bg-[#ff5400] flex gap-1 items-center justify-center px-4 py-3 rounded-lg hover:bg-[#e64d00] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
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
