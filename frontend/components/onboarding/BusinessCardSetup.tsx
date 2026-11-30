import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  Globe,
  Linkedin,
  Twitter,
  Facebook,
  Instagram,
  Github,
} from "lucide-react";
import onboardingService from "@/lib/onboardingService";
import apiClient from "@/lib/apiClient";
import { PhoneCountryCodeSelect } from "@/components/ui/phone-country-code-select";
import { getDialCodeForIso, getIsoForDialCode } from "@/lib/phoneDialCodes";

const SOCIAL_PLATFORMS = [
  { value: "linkedin", label: "LinkedIn", icon: Linkedin },
  { value: "twitter", label: "Twitter", icon: Twitter },
  { value: "facebook", label: "Facebook", icon: Facebook },
  { value: "instagram", label: "Instagram", icon: Instagram },
  { value: "github", label: "GitHub", icon: Github },
  { value: "website", label: "Website", icon: Globe },
  { value: "other", label: "Other", icon: Globe },
];

interface BusinessCardFormData {
  full_name: string;
  designation: string;
  company_name: string;
  phone_country_code: string;
  phone_number: string;
  work_email: string;
  social_links: Array<{ type: string; url: string }>;
}

interface FormErrors {
  full_name?: string;
  designation?: string;
  company_name?: string;
  phone_number?: string;
  work_email?: string;
  social_link?: string;
  submit?: string;
}

interface BusinessCardSetupProps {
  onNext?: (data: BusinessCardFormData) => void;
  onBack?: () => void;
}

export default function BusinessCardSetup({ onNext, onBack }: BusinessCardSetupProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});

  const [formData, setFormData] = useState<BusinessCardFormData>({
    full_name: "",
    designation: "",
    company_name: "",
    phone_country_code: "+1",
    phone_number: "",
    work_email: "",
    social_links: [],
  });

  const [newSocialLinkUrl, setNewSocialLinkUrl] = useState("");

  useEffect(() => {
    // Load saved data from local storage
    const savedData = onboardingService.getBusinessCard();
    if (savedData) {
      setFormData(savedData);
    }
  }, []);

  // Auto-save form data whenever it changes
  useEffect(() => {
    // Only save if at least one field has been filled
    const hasData =
      formData.full_name ||
      formData.designation ||
      formData.company_name ||
      formData.phone_number ||
      formData.work_email ||
      formData.social_links.length > 0;

    if (hasData) {
      onboardingService.saveBusinessCard(formData);
    }
  }, [formData]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
    // Clear error when user types
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: null }));
    }
  };

  const detectPlatformFromUrl = (url) => {
    const urlLower = url.toLowerCase();

    if (urlLower.includes("linkedin.com")) return "linkedin";
    if (urlLower.includes("twitter.com") || urlLower.includes("x.com"))
      return "twitter";
    if (urlLower.includes("facebook.com")) return "facebook";
    if (urlLower.includes("instagram.com")) return "instagram";
    if (urlLower.includes("github.com")) return "github";

    // Check if it's a general website (has http/https but not a known social platform)
    if (urlLower.startsWith("http://") || urlLower.startsWith("https://")) {
      return "website";
    }

    return "other";
  };

  const handleAddSocialLink = () => {
    if (!newSocialLinkUrl.trim()) {
      setErrors((prev) => ({ ...prev, social_link: "Please enter a URL" }));
      return;
    }

    // Basic URL validation
    try {
      new URL(newSocialLinkUrl);
    } catch {
      setErrors((prev) => ({
        ...prev,
        social_link: "Please enter a valid URL",
      }));
      return;
    }

    // Auto-detect platform from URL
    const detectedType = detectPlatformFromUrl(newSocialLinkUrl);

    setFormData((prev) => ({
      ...prev,
      social_links: [
        ...prev.social_links,
        { type: detectedType, url: newSocialLinkUrl },
      ],
    }));

    setNewSocialLinkUrl("");
    setErrors((prev) => ({ ...prev, social_link: null }));
  };

  const handleRemoveSocialLink = (index) => {
    setFormData((prev) => ({
      ...prev,
      social_links: prev.social_links.filter((_, i) => i !== index),
    }));
  };

  const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    // Required fields: Full Name and Work Email
    if (!formData.full_name.trim()) {
      newErrors.full_name = "Full name is required";
    }

    if (!formData.work_email.trim()) {
      newErrors.work_email = "Work email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.work_email)) {
      newErrors.work_email = "Please enter a valid email";
    }

    // Optional fields validation (only if provided)
    if (
      formData.phone_number.trim() &&
      !/^\+?\d[\d\s]{8,19}$/.test(formData.phone_number.replace(/\s/g, ""))
    ) {
      newErrors.phone_number = "Please enter a valid phone number";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setLoading(true);
    try {
      // Save to local storage only - will be sent to backend when onboarding completes
      onboardingService.saveBusinessCard(formData);

      // Move to next step and pass formData to parent
      if (onNext) {
        onNext(formData);
      } else {
        router.push("/onboarding/calendar");
      }
    } catch (error) {
      console.error("Failed to save business card", error);
      setErrors({
        submit: "Failed to save business card data",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    onboardingService.saveBusinessCard(formData);
    if (onBack) {
      onBack();
    } else {
      router.push("/onboarding/profile");
    }
  };

  const getSocialIcon = (type) => {
    const platform = SOCIAL_PLATFORMS.find((p) => p.value === type);
    return platform ? platform.icon : Globe;
  };

  return (
    <div className="bg-white flex gap-10 items-center justify-center min-h-screen" style={{ alignItems: 'flex-start' }}>
      {/* Left Side - Branding & Info */}
      <div className="flex-1 flex flex-col gap-8 min-w-[390px] p-5">
        <div 
          className="flex flex-col gap-8 items-start justify-end overflow-hidden pl-8 pt-8 rounded-2xl min-h-[600px]"
          style={{
            background: 'linear-gradient(180deg, #F7EAD3 -88.58%, rgba(247, 234, 211, 0.00) 100%)'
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
                src="/images/business-card-details-screen.png"
                alt="Business Card Details Dashboard Preview"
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
                Step - 3
              </p>
            </div>
            <div className="flex flex-col gap-3 w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Create Your Business Card
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                Share your professional information with your team
              </p>
            </div>
          </div>

          {/* Stepper */}
          <div className="flex gap-3 items-center justify-center w-full">
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#b2b2b2] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#b2b2b2] h-1.5 rounded-2xl" />
          </div>
        </div>
      </div>

      {/* Right Side - Form */}
      <div className="flex-1 flex flex-col items-start min-w-[390px] rounded-2xl overflow-y-auto pt-7">
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-8 items-start w-full px-16 py-0 h-full justify-between"
        >
          {/* Form Content */}
          <div className="flex flex-col gap-6 w-full">
            {/* Header */}
            <div className="flex flex-col gap-3 items-start justify-center w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Add your business card details
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                These details will automatically appear in QR forms, meetups,
                and leads.
              </p>
            </div>

            {/* Form Fields */}
            <div className="flex flex-col gap-4 w-full">
              {/* Full Name */}
              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Full Name <span className="text-[#f60e0e]">*</span>
                </label>
                <div className={`border border-solid flex items-center p-4 rounded-lg w-full ${
                  errors.full_name ? "border-red-500" : "border-[#e5e7eb]"
                }`}>
                  <input
                    type="text"
                    name="full_name"
                    value={formData.full_name}
                    onChange={handleInputChange}
                    placeholder="Enter your full name"
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  />
                </div>
                {errors.full_name && (
                  <span className="text-red-500 text-xs">
                    {errors.full_name}
                  </span>
                )}
              </div>

              {/* Designation */}
              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Designation
                </label>
                <div className={`border border-solid flex items-center p-4 rounded-lg w-full ${
                  errors.designation ? "border-red-500" : "border-[#e5e7eb]"
                }`}>
                  <input
                    type="text"
                    name="designation"
                    value={formData.designation}
                    onChange={handleInputChange}
                    placeholder="e.g., Product Manager"
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  />
                </div>
                {errors.designation && (
                  <span className="text-red-500 text-xs">
                    {errors.designation}
                  </span>
                )}
              </div>

              {/* Company */}
              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Company
                </label>
                <div className={`border border-solid flex items-center p-4 rounded-lg w-full ${
                  errors.company_name ? "border-red-500" : "border-[#e5e7eb]"
                }`}>
                  <input
                    type="text"
                    name="company_name"
                    value={formData.company_name}
                    onChange={handleInputChange}
                    placeholder="Enter company name"
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  />
                </div>
                {errors.company_name && (
                  <span className="text-red-500 text-xs">
                    {errors.company_name}
                  </span>
                )}
              </div>

              {/* Phone Number */}
              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Phone Number
                </label>
                <div className="flex gap-2 w-full">
                  <PhoneCountryCodeSelect
                    value={getIsoForDialCode(formData.phone_country_code || "+1")}
                    onValueChange={(iso2) =>
                      setFormData((prev) => ({
                        ...prev,
                        phone_country_code: getDialCodeForIso(iso2),
                      }))
                    }
                    triggerClassName="h-auto w-[130px] rounded-lg border-[#e5e7eb] p-4 text-sm font-medium text-[#1a1a1a]"
                  />
                  <div className={`flex-1 border border-solid flex items-center p-4 rounded-lg ${
                    errors.phone_number ? "border-red-500" : "border-[#e5e7eb]"
                  }`}>
                    <input
                      type="tel"
                      name="phone_number"
                      value={formData.phone_number}
                      onChange={handleInputChange}
                      placeholder="98765 43210"
                      className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                    />
                  </div>
                </div>
                {errors.phone_number && (
                  <span className="text-red-500 text-xs">
                    {errors.phone_number}
                  </span>
                )}
              </div>

              {/* Work Email */}
              <div className="flex flex-col gap-1.5 w-full">
                <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                  Work Email <span className="text-[#f60e0e]">*</span>
                </label>
                <div className={`border border-solid flex items-center p-4 rounded-lg w-full ${
                  errors.work_email ? "border-red-500" : "border-[#e5e7eb]"
                }`}>
                  <input
                    type="email"
                    name="work_email"
                    value={formData.work_email}
                    onChange={handleInputChange}
                    placeholder="name@company.com"
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  />
                </div>
                {errors.work_email && (
                  <span className="text-red-500 text-xs">
                    {errors.work_email}
                  </span>
                )}
              </div>

              {/* Social Links */}
              <div className="flex flex-col gap-1.5 w-full">
                <div className="flex justify-between items-center w-full">
                  <label className="font-medium text-[#1a1a1a] text-sm leading-[1.45]">
                    Social Links
                  </label>

                  <button
                    type="button"
                    onClick={handleAddSocialLink}
                    className="flex items-center gap-2 px-2 py-0 rounded-lg"
                  >
                    <Plus className="w-4 h-4 text-[#3f96ff]" />
                    <span className="text-sm font-medium text-[#3f96ff]">
                      Add New
                    </span>
                  </button>
                </div>

                {/* Added Social Links */}
                {formData.social_links.length > 0 && (
                  <div className="flex flex-col gap-2 mb-2">
                    {formData.social_links.map((link, index) => {
                      const Icon = getSocialIcon(link.type);
                      return (
                        <div
                          key={index}
                          className="flex items-center gap-2 px-3 py-2 bg-gray-50 rounded-lg border border-gray-200"
                        >
                          <Icon className="w-4 h-4 text-gray-600" />
                          <span className="text-xs font-medium text-gray-700 capitalize">
                            {link.type}:
                          </span>
                          <span className="text-xs text-gray-600 flex-1 truncate">
                            {link.url}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSocialLink(index)}
                            className="p-1 hover:bg-red-100 rounded"
                          >
                            <X className="w-4 h-4 text-red-500" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add New Label with Plus Icon */}

                {/* Add New Social Link Input */}
                <div className="border border-solid border-[#e5e7eb] flex items-center p-4 rounded-lg w-full">
                  <input
                    type="url"
                    value={newSocialLinkUrl}
                    onChange={(e) => setNewSocialLinkUrl(e.target.value)}
                    onKeyPress={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddSocialLink();
                      }
                    }}
                    placeholder="Paste profile link (LinkedIn, Twitter, etc.)"
                    className="border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                  />
                </div>
                {errors.social_link && (
                  <span className="text-red-500 text-xs">
                    {errors.social_link}
                  </span>
                )}
              </div>
            </div>

            {/* General Error */}
            {errors.submit && (
              <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-lg text-sm">
                {errors.submit}
              </div>
            )}
          </div>

          {/* Navigation Buttons */}
          <div className="flex gap-3 items-center justify-between w-full">
            <button
              type="button"
              onClick={handleBack}
              className="flex items-center gap-1 px-4 py-3 border border-[#e5e7eb] rounded-lg text-sm font-medium text-[#4a4a4a] hover:bg-gray-50 transition-all"
            >
              <ChevronLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-1 px-4 py-3 bg-[#ff5400] rounded-lg text-sm font-medium text-white hover:bg-[#e64d00] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? "Saving..." : "Continue"}
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
