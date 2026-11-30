import { useState, useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import apiClient from "@/lib/apiClient";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";

/**
 * Profile Component
 *
 * Displays and allows editing of user onboarding details:
 * - Personal profile information (name, role, bio, photo)
 * - Company information (name, industry, website)
 * - Calendar connections
 * - Team members/invitations
 */
export default function Profile() {
  const { data: session } = useSession();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Profile data state
  const [profileData, setProfileData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    role: "",
    bio: "",
    photo: "",
  });

  // Company data state
  const [companyData, setCompanyData] = useState({
    name: "",
    industry: "",
    website: "",
    companySize: "",
  });

  // Calendar data state
  const [calendarData, setCalendarData] = useState({
    provider: "",
    connectedAt: "",
  });

  // Ref to track if data has been loaded to prevent refetching on rerenders
  const dataLoadedRef = useRef(false);
  const sessionEmailRef = useRef(null);

  /**
   * Load onboarding data from backend API
   */
  const loadOnboardingData = async () => {
    try {
      setLoading(true);
      setError("");

      // Fetch onboarding data from backend
      const data = await apiClient.fetch("/v1/onboarding/");

      // Load profile data
      if (data.profile) {
        const fullName = data.profile.full_name || "";
        const nameParts = fullName.trim().split(" ");
        const firstName = nameParts[0] || "";
        const lastName = nameParts.slice(1).join(" ") || "";

        setProfileData({
          firstName,
          lastName,
          email: data.user_email || session?.user?.email || "",
          role: data.profile.role || "",
          bio: data.profile.bio || "",
          photo: data.profile.photo || "",
        });
      } else {
        setProfileData((prev) => ({
          ...prev,
          email: data.user_email || session?.user?.email || "",
        }));
      }

      // Load company data
      if (data.company) {
        setCompanyData({
          name: data.company.name || "",
          industry: data.company.industry || "",
          website: data.company.website || "",
          companySize: data.company.company_size || "",
        });
      }

      // Load calendar data
      if (data.calendar && data.calendar.is_connected) {
        setCalendarData({
          provider: data.calendar.provider || "",
          connectedAt: data.calendar.connected_at || "",
        });
      }
    } catch (err) {
      // If 404, user hasn't started onboarding yet - that's okay
      if (err.message?.includes("404") || err.message?.includes("not found")) {
        // Set default values with email from session
        setProfileData((prev) => ({
          ...prev,
          email: session?.user?.email || "",
        }));
      } else {
        setError(err.message || "Failed to load profile data");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Only load data if:
    // 1. Session exists
    // 2. Data hasn't been loaded yet OR session email has changed
    const currentEmail = session?.user?.email;
    const shouldLoad =
      session &&
      (!dataLoadedRef.current || sessionEmailRef.current !== currentEmail);

    if (shouldLoad) {
      dataLoadedRef.current = true;
      sessionEmailRef.current = currentEmail;
      loadOnboardingData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.email]); // Only depend on email, not entire session object

  /**
   * Handle profile field changes
   */
  const handleProfileChange = (field, value) => {
    setProfileData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  /**
   * Handle company field changes
   */
  const handleCompanyChange = (field, value) => {
    setCompanyData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  /**
   * Save all profile changes
   */
  const handleSaveProfile = async () => {
    try {
      setSaving(true);
      setError("");
      setSuccessMessage("");

      // Prepare full name
      const fullName =
        `${profileData.firstName} ${profileData.lastName}`.trim();

      if (!fullName) {
        setError("First name and last name are required");
        setSaving(false);
        return;
      }

      if (!profileData.role) {
        setError("Role is required");
        setSaving(false);
        return;
      }

      // Update profile via backend API
      await apiClient.fetch("/v1/onboarding/profile/", {
        method: "POST",
        body: JSON.stringify({
          full_name: fullName,
          role: profileData.role,
          bio: profileData.bio || "",
          photo: profileData.photo || "",
        }),
      });

      setSuccessMessage("Profile updated successfully!");
      setTimeout(() => setSuccessMessage(""), 3000);

      // Reload data after successful save to get latest from server
      loadOnboardingData();
    } catch (err) {
      setError(err.message || "Failed to save profile");
    } finally {
      setSaving(false);
    }
  };

  /**
   * Save all company changes
   */
  const handleSaveCompany = async () => {
    try {
      setSaving(true);
      setError("");
      setSuccessMessage("");

      if (!companyData.name) {
        setError("Company name is required");
        setSaving(false);
        return;
      }

      // Update company via backend API
      await apiClient.fetch("/v1/onboarding/company/", {
        method: "POST",
        body: JSON.stringify({
          name: companyData.name,
          industry: companyData.industry || "",
          website: companyData.website || "",
          company_size: companyData.companySize || "",
        }),
      });

      setSuccessMessage("Company information updated successfully!");
      setTimeout(() => setSuccessMessage(""), 3000);

      // Reload data after successful save to get latest from server
      loadOnboardingData();
    } catch (err) {
      setError(err.message || "Failed to save company information");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-lg text-gray-600">Loading profile...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-3xl font-bold">Profile</h1>
        <p className="text-gray-600 mt-2">
          Manage your personal and company information
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded">
          {error}
        </div>
      )}

      {successMessage && (
        <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded">
          {successMessage}
        </div>
      )}

      {/* Personal Profile Section */}
      <Card>
        <CardHeader>
          <CardTitle>Personal Information</CardTitle>
          <CardDescription>
            Update your personal details and profile information
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                First Name
              </label>
              <input
                type="text"
                value={profileData.firstName}
                onChange={(e) =>
                  handleProfileChange("firstName", e.target.value)
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Enter first name"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Last Name
              </label>
              <input
                type="text"
                value={profileData.lastName}
                onChange={(e) =>
                  handleProfileChange("lastName", e.target.value)
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Enter last name"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Email (Read-only)
            </label>
            <input
              type="email"
              value={profileData.email}
              disabled
              className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-gray-100 text-gray-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Role/Title
              </label>
              <select
                value={profileData.role}
                onChange={(e) => handleProfileChange("role", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
              >
                <option value="">Select role</option>
                {/* Preserve any previously saved value even if not in the list */}
                {profileData.role &&
                  ![
                    "founder",
                    "ceo",
                    "manager",
                    "team_lead",
                    "employee",
                    "other",
                    "event_manager",
                  ].includes(profileData.role) && (
                    <option value={profileData.role}>{profileData.role}</option>
                  )}
                <option value="founder">Founder</option>
                <option value="ceo">CEO</option>
                <option value="manager">Manager</option>
                <option value="team_lead">Team Lead</option>
                <option value="employee">Employee</option>
                <option value="event_manager">Event Manager</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Photo URL
              </label>
              <input
                type="url"
                value={profileData.photo}
                onChange={(e) => handleProfileChange("photo", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="https://example.com/photo.jpg"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Bio
            </label>
            <textarea
              value={profileData.bio}
              onChange={(e) => handleProfileChange("bio", e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Tell us about yourself"
              rows="4"
            />
          </div>

          <div className="pt-4">
            <Button
              onClick={handleSaveProfile}
              disabled={saving}
              className="w-full sm:w-auto"
            >
              {saving ? "Saving..." : "Save Profile"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Company Information Section */}
      <Card>
        <CardHeader>
          <CardTitle>Company Information</CardTitle>
          <CardDescription>
            Update your company and organization details
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Company Name
            </label>
            <input
              type="text"
              value={companyData.name}
              onChange={(e) => handleCompanyChange("name", e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Enter company name"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Industry
              </label>
              <select
                value={companyData.industry}
                onChange={(e) =>
                  handleCompanyChange("industry", e.target.value)
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Select industry</option>
                <option value="Technology">Technology</option>
                <option value="Healthcare">Healthcare</option>
                <option value="Finance">Finance</option>
                <option value="Education">Education</option>
                <option value="Retail">Retail</option>
                <option value="Manufacturing">Manufacturing</option>
                <option value="Real Estate">Real Estate</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Company Size
              </label>
              <select
                value={companyData.companySize}
                onChange={(e) =>
                  handleCompanyChange("companySize", e.target.value)
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Select company size</option>
                {/* Preserve any previously saved value even if not in the list */}
                {companyData.companySize &&
                  ![
                    "1-10 employees",
                    "11-50 employees",
                    "51-200 employees",
                    "201-500 employees",
                    "501+ employees",
                  ].includes(companyData.companySize) && (
                    <option value={companyData.companySize}>
                      {companyData.companySize}
                    </option>
                  )}
                <option value="1-10 employees">1-10 employees</option>
                <option value="11-50 employees">11-50 employees</option>
                <option value="51-200 employees">51-200 employees</option>
                <option value="201-500 employees">201-500 employees</option>
                <option value="501+ employees">501+ employees</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Website
            </label>
            <input
              type="url"
              value={companyData.website}
              onChange={(e) => handleCompanyChange("website", e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="https://company.com"
            />
          </div>

          <div className="pt-4">
            <Button
              onClick={handleSaveCompany}
              disabled={saving}
              className="w-full sm:w-auto"
            >
              {saving ? "Saving..." : "Save Company Info"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Calendar Connections Section */}
      {calendarData.provider && (
        <Card>
          <CardHeader>
            <CardTitle>Calendar Integration</CardTitle>
            <CardDescription>Connected calendar services</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
              <div>
                <p className="font-medium text-gray-900">
                  {calendarData.provider.charAt(0).toUpperCase() +
                    calendarData.provider.slice(1)}{" "}
                  Calendar
                </p>
                {calendarData.connectedAt && (
                  <p className="text-sm text-gray-600">
                    Connected on{" "}
                    {new Date(calendarData.connectedAt).toLocaleDateString()}
                  </p>
                )}
              </div>
              <div className="text-green-600 text-sm font-medium">
                ✓ Connected
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
