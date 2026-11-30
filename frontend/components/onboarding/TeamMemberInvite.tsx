import { useState } from "react";
import { ChevronRight, ChevronLeft, X } from "lucide-react";
import toast from "react-hot-toast";
import { onboardingService } from "@/lib/onboardingService";

/**
 * TeamMemberInvite Component
 *
 * Fourth and final step in the onboarding flow.
 * Allows users to invite team members by email (optional).
 * When completed, triggers SINGLE API call to submit all onboarding data.
 *
 * This component:
 * 1. Collects invitation emails locally
 * 2. Calls onComplete() which triggers completeOnboarding()
 * 3. completeOnboarding() makes the ONLY API call during entire flow
 */
// event-management/fontend/components/onboarding/TeamMemberInvite.tsx
export default function TeamMemberInvite({
  onComplete,
  onSkip,
  onBack,
  initialData = [],
  loading = false,
}) {
  const [emailInput, setEmailInput] = useState("");
  const [role, setRole] = useState("");
  // Store array of objects with email and role
  const [teamMembers, setTeamMembers] = useState(initialData || []);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Email validation regex
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const roles = [
    "Event Manager",
    "Sales Representative",
    "Marketing Manager",
    "Account Executive",
    "Business Development",
    "Customer Success",
    "Operations Manager",
    "Finance Manager",
    "Executive/C-Level",
    "Other",
  ];

  const handleAddEmail = (e) => {
    if (e) {
      e.preventDefault(); // Prevent form submission if inside a form
    }

    const emailToAdd = emailInput.trim();

    if (!emailToAdd) {
      setError("Please enter an email address");
      return;
    }

    if (!emailRegex.test(emailToAdd)) {
      setError("Please enter a valid email address");
      return;
    }

    // Check if email already exists
    if (teamMembers.some((member) => member.email === emailToAdd)) {
      setError("This email has already been added");
      return;
    }

    if (!role) {
      setError("Please select a role for this team member");
      return;
    }

    // Add new team member with email and role
    setTeamMembers([...teamMembers, { email: emailToAdd, role: role }]);
    setEmailInput("");
    setRole("");
    setError("");
  };

  const handleRemoveEmail = (emailToRemove) => {
    setTeamMembers(
      teamMembers.filter((member) => member.email !== emailToRemove),
    );
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddEmail(e);
    }
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    try {
      // Store invitations in onboarding service (LOCAL STORAGE)
      // This does NOT make any API calls yet
      if (teamMembers.length > 0) {
        // Convert to format expected by API (array of emails with roles)
        await onboardingService.submitInvitationsStep(teamMembers);
      }

      // Call parent's onComplete callback
      // This is where the SINGLE API call happens (in parent OnboardingFlow)
      await onComplete(teamMembers);
    } catch (err) {
      console.error("Failed to save invitations", err);
      setError(err.message || "Failed to save invitations");
      toast.error(err.message || "Failed to save invitations");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSkip = async () => {
    // Skip should work even without any emails
    try {
      setIsSubmitting(true);
      await onSkip();
    } catch (err) {
      console.error("Failed to skip", err);
      toast.error("Failed to proceed. Please try again.");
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
                src="/images/invite-team-members.png"
                alt="Invite Team Members Dashboard Preview"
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
                Invite Your Team
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                Collaborate with your team to manage events effectively.
              </p>
            </div>
          </div>

          {/* Stepper */}
          <div className="flex gap-3 items-center justify-center w-full">
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
          </div>
        </div>
      </div>

      {/* Right Side - Form */}
      <div className="flex-1 flex flex-col items-start min-w-[390px] py-8 rounded-2xl overflow-y-auto h-[95vh]">
        <div className="flex flex-col gap-8 items-start w-full px-12 h-full justify-between">
          {/* Form Content */}
          <div className="flex flex-col gap-8 items-start w-full">
            {/* Form Header */}
            <div className="flex flex-col gap-3 w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Add Team Members
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                Enter email addresses to send invitations. They'll receive an
                email to join your workspace.
              </p>
            </div>

            {/* Form Content */}
            <div className="flex flex-col gap-4 w-full">
              {/* Input Row */}
              <div className="flex gap-4 w-full items-end">
                {/* Email Input */}
                <div className="flex flex-col gap-1.5 flex-1">
                  <label
                    htmlFor="email-input"
                    className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                  >
                    Email Address
                  </label>
                  <div
                    className={`border border-solid flex items-center p-4 rounded-lg ${
                      error ? "border-[#f60e0e]" : "border-[#e5e7eb]"
                    }`}
                  >
                    <input
                      id="email-input"
                      type="email"
                      placeholder="colleague@company.com"
                      value={emailInput}
                      onChange={(e) => {
                        setEmailInput(e.target.value);
                        if (error) setError("");
                      }}
                      onKeyDown={handleKeyDown}
                      disabled={isSubmitting || loading}
                      className="flex-1 border-0 p-0 h-auto w-full text-sm font-medium text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                    />
                  </div>
                </div>

                {/* Role Select */}
                <div className="flex flex-col gap-1.5 flex-1">
                  <label
                    htmlFor="role"
                    className="font-medium text-[#1a1a1a] text-sm leading-[1.45]"
                  >
                    Role
                  </label>
                  <div className="border border-solid border-[#e5e7eb] flex items-center p-4 rounded-lg w-full">
                    <select
                      name="role"
                      id="role"
                      value={role}
                      className="border-0 p-0 h-auto w-full text-sm font-medium text-[#6f6f6f] focus:outline-none focus:ring-0 focus-visible:ring-0 bg-transparent"
                      onChange={(e) => {
                        setRole(e.target.value);
                        if (error) setError("");
                      }}
                      disabled={isSubmitting || loading}
                    >
                      <option value="">Select Role</option>
                      {roles.map((roleOption) => (
                        <option key={roleOption} value={roleOption}>
                          {roleOption}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Add Button */}
                <button
                  type="button"
                  onClick={handleAddEmail}
                  disabled={
                    isSubmitting || loading || !emailInput.trim() || !role
                  }
                  className="bg-[#ff5400] px-6 py-4 rounded-lg text-sm font-medium text-white hover:bg-[#e64d00] disabled:opacity-50 disabled:cursor-not-allowed transition-all whitespace-nowrap"
                >
                  Add Member
                </button>
              </div>

              {/* Error Message */}
              {error && <p className="text-sm text-[#f60e0e] -mt-2">{error}</p>}

              {/* Team Members List */}
              {teamMembers.length > 0 && (
                <div className="rounded-lg border border-[#e5e7eb] bg-orange-50/30 p-4 w-full">
                  <label className="mb-3 block text-xs font-medium uppercase text-[#4a4a4a]">
                    Team Members to Invite ({teamMembers.length})
                  </label>
                  <div className="flex flex-col gap-2">
                    {teamMembers.map((member, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between rounded-lg border border-[#e5e7eb] bg-white px-4 py-3 text-sm shadow-sm"
                      >
                        <div className="flex flex-col gap-1">
                          <span className="font-medium text-[#1a1a1a]">
                            {member.email}
                          </span>
                          <span className="text-xs text-[#6f6f6f]">
                            {member.role}
                          </span>
                        </div>
                        <button
                          onClick={() => handleRemoveEmail(member.email)}
                          className="rounded-full p-1.5 hover:bg-gray-100 text-gray-400 hover:text-[#f60e0e] transition-colors"
                          type="button"
                          disabled={isSubmitting || loading}
                        >
                          <X className="h-4 w-4" />
                          <span className="sr-only">Remove {member.email}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-4 justify-between w-full">
            <button
              type="button"
              onClick={onBack}
              disabled={isSubmitting || loading}
              className="border border-[#e5e7eb] bg-white flex gap-1 items-center justify-center px-4 py-3 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              <ChevronLeft className="w-4 h-4 text-[#1a1a1a]" />
              <span className="font-medium text-[#1a1a1a] text-sm">Back</span>
            </button>
            <div className="flex gap-3 flex-1 justify-end">
              <button
                type="button"
                onClick={handleSkip}
                disabled={isSubmitting || loading}
                className="border border-[#e5e7eb] bg-white px-4 py-3 rounded-lg text-sm font-medium text-[#1a1a1a] hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Skip for now
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting || loading || teamMembers.length === 0}
                className="bg-[#ff5400] flex gap-1 items-center justify-center px-4 py-3 rounded-lg hover:bg-[#e64d00] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                <span className="font-medium text-white text-sm pl-2">
                  {isSubmitting || loading
                    ? "Sending..."
                    : "Send Invites & Continue"}
                </span>
                <ChevronRight className="w-4 h-4 text-white" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
