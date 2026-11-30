/**
 * Onboarding Service
 *
 * Handles all onboarding API interactions with a single unified endpoint.
 * Collects data across multiple steps and submits in one API call at the end.
 *
 * Benefits:
 * - Single API call reduces latency
 * - Atomic operation - all or nothing
 * - Better error handling and rollback
 * - Improved performance
 */
// event-management/frontend/lib/onboardingService.js
import apiClient from "./apiClient";

class OnboardingService {
  constructor() {
    this.DEFAULT_STORAGE_KEY = "onboarding_data_draft";
    this.data = this.loadFromStorage() || this.getInitialState();
  }

  getInitialState() {
    return {
      userId: null,
      company: null,
      profile: null,
      icp: null,
      goals: null,
      businessCard: null,
      calendar: null,
      invitations: [],
    };
  }

  /**
   * Get the storage key, optionally user-specific
   */
  getStorageKey(userId) {
    if (userId) {
      return `${this.DEFAULT_STORAGE_KEY}_${userId}`;
    }
    return this.DEFAULT_STORAGE_KEY;
  }

  /**
   * Save draft data to localStorage
   */
  saveToStorage() {
    if (typeof window !== "undefined") {
      const key = this.getStorageKey(this.data.userId);
      localStorage.setItem(key, JSON.stringify(this.data));
    }
  }

  /**
   * Load draft data from localStorage
   */
  loadFromStorage(userId = null) {
    if (typeof window !== "undefined") {
      const key = this.getStorageKey(userId);
      const stored = localStorage.getItem(key);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          // If we requested a specific user, ensure it matches
          if (userId && parsed.userId && parsed.userId !== userId) {
            return null;
          }
          return parsed;
        } catch (e) {
          return null;
        }
      }
    }
    return null;
  }

  /**
   * Initialize service for a specific user
   */
  initForUser(userId) {
    if (!userId) return;

    // If user changed, load their specific data or reset
    if (this.data.userId !== userId) {
      const userSpecificData = this.loadFromStorage(userId);
      if (userSpecificData) {
        this.data = userSpecificData;
      } else {
        this.data = this.getInitialState();
        this.data.userId = userId;
      }
    }
  }

  /**
   * Reset all collected data
   */
  resetData() {
    const userId = this.data.userId;
    this.data = this.getInitialState();
    this.data.userId = userId;

    if (typeof window !== "undefined") {
      localStorage.removeItem(this.getStorageKey(userId));
      localStorage.removeItem(this.getStorageKey()); // Also clear legacy key
    }
  }

  /**
   * Update company information
   * Called from CompanyCreation component but doesn't submit yet
   */
  setCompanyData(companyData) {
    if (!companyData) {
      throw new Error("Company data is required");
    }
    this.data.company = {
      name: companyData.companyName,
      industry: companyData.industry,
      website: companyData.website || "",
      company_sizes: companyData.companySizes || [],
      // target_region: companyData.targetRegion || "",
    };
    // Store job title in profile if provided (for backward compatibility)
    if (companyData.jobTitle) {
      if (!this.data.profile) {
        this.data.profile = {};
      }
      this.data.profile.job_title = companyData.jobTitle;
    }
    this.saveToStorage();
  }

  /**
   * Update personal profile information
   * Called from ProfileSetup component but doesn't submit yet
   */
  setProfileData(profileData) {
    if (!profileData) {
      throw new Error("Profile data is required");
    }
    this.data.profile = {
      full_name: profileData.fullName,
      work_email: profileData.workEmail,
      role: profileData.role,
      job_title: profileData.jobTitle || "",
      bio: profileData.bio || "",
      photo: profileData.photo || "",
    };
    this.saveToStorage();
  }

  setICPData(icpData) {
    if (!icpData) {
      throw new Error("ICP data is required");
    }

    this.data.icp = {
      target_roles: icpData.targetRoles || [],
      target_company_sizes: icpData.targetCompanySizes || [],
    };

    this.saveToStorage();
  }

  setGoalsData(goalsData) {
    if (!goalsData) {
      throw new Error("Goals data is required");
    }

    this.data.goals = {
      primary_goals: goalsData.primaryGoals || [],
      average_deal_size: goalsData.averageDealSize || "",
      event_budget: goalsData.eventBudget || "",
      target_region: goalsData.targetRegion ? goalsData.targetRegion.toLowerCase() : "",
    };

    this.saveToStorage();
  }

  getICPData() {
    if (!this.data.icp) return null;

    return {
      targetRoles: this.data.icp.target_roles || [],
      targetCompanySizes: this.data.icp.target_company_sizes || [],
    };
  }

  getGoalsData() {
    if (!this.data.goals) return null;

    return {
      primaryGoals: this.data.goals.primary_goals || [],
      averageDealSize: this.data.goals.average_deal_size || "",
      eventBudget: this.data.goals.event_budget || "",
      targetRegion: this.data.goals.target_region || "",
    };
  }

  /**
   * Update business card information
   * Called from BusinessCardSetup component but doesn't submit yet
   */
  saveBusinessCard(businessCardData) {
    if (!businessCardData) {
      this.data.businessCard = null;
    } else {
      this.data.businessCard = {
        full_name: businessCardData.full_name,
        designation: businessCardData.designation,
        company_name: businessCardData.company_name,
        phone_country_code: businessCardData.phone_country_code,
        phone_number: businessCardData.phone_number,
        work_email: businessCardData.work_email,
        social_links: businessCardData.social_links || [],
        website: businessCardData.website || "",
        location: businessCardData.location || "",
        bio: businessCardData.bio || "",
        layout_id: businessCardData.layout_id || "",
        colors: businessCardData.colors || null,
        card_avatar_url: businessCardData.card_avatar_url || "",
        company_logo: businessCardData.company_logo || "",
        banner_image_url: businessCardData.banner_image_url || "",
      };
    }
    this.saveToStorage();
  }

  /**
   * Get business card data
   */
  getBusinessCard() {
    return this.data.businessCard;
  }

  /**
   * Update calendar connection information
   * Called from CalendarIntegration component but doesn't submit yet
   */
  setCalendarData(calendarData) {
    if (!calendarData) {
      this.data.calendar = null;
    } else {
      this.data.calendar = {
        provider: calendarData.provider,
        access_token: calendarData.accessToken || calendarData.code || "", // Support code as well
        refresh_token: calendarData.refreshToken || "",
        token_expiry: calendarData.tokenExpiry || null,
        calendar_id: calendarData.calendarId || "",
        calendar_email: calendarData.calendarEmail || "",
      };
    }
    this.saveToStorage();
  }

  /**
   * Update team invitations
   * Called from TeamMemberInvite component but doesn't submit yet
   */
  setInvitations(invitations) {
    this.data.invitations = (invitations || []).map((inv) => ({
      email: inv.email,
      name: inv.name || "",
      role: inv.role || "",
    }));
    this.saveToStorage();
  }

  /**
   * Get current onboarding data
   */
  getData() {
    return { ...this.data };
  }

  /**
   * Get company data
   */
  getCompanyData() {
    if (!this.data.company) return null;
    return {
      companyName: this.data.company.name,
      industry: this.data.company.industry,
      companySizes: this.data.company.company_sizes || [],
      // targetRegion: this.data.company.target_region || "",
      website: this.data.company.website,
      jobTitle: this.data.profile?.job_title || null,
    };
  }

  /**
   * Get profile data
   */
  getProfileData() {
    if (!this.data.profile) return null;
    const nameParts = (this.data.profile.full_name || "").split(" ");
    return {
      firstName: nameParts[0] || "",
      lastName: nameParts.slice(1).join(" ") || "",
      // role: this.data.profile.role,
      job_title: this.data.profile.job_title,
      bio: this.data.profile.bio,
      photo: this.data.profile.photo,
    };
  }

  /**
   * Step 1: Submit company information
   * This only creates/updates company data in the session
   */
  async submitCompanyStep(companyData) {
    try {
      this.setCompanyData(companyData);

      // For now, we don't make an API call here
      // Just store the data locally until final submission
      return {
        success: true,
        message: "Company information saved",
      };
    } catch (error) {
      throw new Error(error.message || "Failed to process company information");
    }
  }

  /**
   * Step 2: Submit profile information
   */
  async submitProfileStep(profileData) {
    try {
      this.setProfileData(profileData);

      return {
        success: true,
        message: "Profile information saved",
      };
    } catch (error) {
      throw new Error(error.message || "Failed to process profile information");
    }
  }

  /**
   * Step 3: Submit calendar connection
   */
  async submitCalendarStep(calendarData) {
    try {
      this.setCalendarData(calendarData);

      return {
        success: true,
        message: "Calendar information saved",
      };
    } catch (error) {
      throw new Error(
        error.message || "Failed to process calendar information",
      );
    }
  }

  /**
   * Step 4: Submit invitations
   */
  async submitInvitationsStep(invitations) {
    try {
      this.setInvitations(invitations);

      return {
        success: true,
        message: "Invitations prepared",
      };
    } catch (error) {
      throw new Error(error.message || "Failed to process invitations");
    }
  }

  /**
   * FINAL STEP: Complete onboarding with single API call
   * This is called only once at the very end
   * Makes ONE POST request to /api/v1/onboarding/ with all collected data
   */
  async completeOnboarding() {
    try {
      // Merge storage draft under current in-memory state (do not clobber
      // company/profile/card just set by the submit path).
      const storedData = this.loadFromStorage();
      if (storedData) {
        this.data = {
          ...storedData,
          ...this.data,
          userId: this.data.userId || storedData.userId,
          company: this.data.company || storedData.company,
          profile: this.data.profile || storedData.profile,
          businessCard:
            this.data.businessCard !== undefined
              ? this.data.businessCard
              : storedData.businessCard,
          icp: this.data.icp || storedData.icp,
          goals: this.data.goals || storedData.goals,
          calendar:
            this.data.calendar !== undefined
              ? this.data.calendar
              : storedData.calendar,
          invitations:
            this.data.invitations?.length > 0
              ? this.data.invitations
              : storedData.invitations || [],
        };
      }

      if (!this.data.company) {
        throw new Error("Company information is required");
      }

      if (!this.data.profile) {
        throw new Error("Profile information is required");
      }

      if (!this.data.profile.full_name) {
        throw new Error("Full name is required");
      }

      // Ensure token exists
      const token = await apiClient.getAccessToken();
      if (!token) {
        throw new Error("Authentication required. Please login again.");
      }

      // Prepare complete payload for single API call
      const payload = {
        // Company data
        company: {
          name: this.data.company.name,
          industry: this.data.company.industry,
          website: this.data.company.website,
          company_sizes: this.data.company.company_sizes || [],
          // target_region: this.data.company.target_region || "",
        },

        // Profile data
        profile: {
          full_name: this.data.profile.full_name,
          work_email: this.data.profile.work_email,
          // role: this.data.profile.role,
          job_title: this.data.profile.job_title,
          bio: this.data.profile.bio,
          photo: this.data.profile.photo,
        },

        ...(this.data.icp && {
          icp: {
            target_roles: this.data.icp.target_roles,
            target_company_sizes:
              this.data.icp.target_company_sizes,
          },
        }),

        ...(this.data.goals && {
          goals: {
            primary_goals: this.data.goals.primary_goals,
            average_deal_size:
              this.data.goals.average_deal_size,
            event_budget: this.data.goals.event_budget,
            target_region: this.data.goals.target_region || "",
          },
        }),

        // Business card data (optional)
        ...(this.data.businessCard && {
          business_card: {
            full_name: this.data.businessCard.full_name,
            designation: this.data.businessCard.designation,
            company_name: this.data.businessCard.company_name,
            phone_country_code: this.data.businessCard.phone_country_code,
            phone_number: this.data.businessCard.phone_number,
            work_email: this.data.businessCard.work_email,
            social_links: this.data.businessCard.social_links,
            website: this.data.businessCard.website || "",
            location: this.data.businessCard.location || "",
            bio: this.data.businessCard.bio || "",
            layout_id: this.data.businessCard.layout_id || "",
            colors: this.data.businessCard.colors || null,
            card_avatar_url: this.data.businessCard.card_avatar_url || "",
            company_logo: this.data.businessCard.company_logo || "",
            banner_image_url: this.data.businessCard.banner_image_url || "",
          },
        }),

        // Calendar data (optional)
        ...(this.data.calendar && {
          calendar: {
            provider: this.data.calendar.provider,
            access_token: this.data.calendar.access_token,
            refresh_token: this.data.calendar.refresh_token,
            token_expiry: this.data.calendar.token_expiry,
            calendar_id: this.data.calendar.calendar_id,
            calendar_email: this.data.calendar.calendar_email,
          },
        }),

        // Invitations (optional)
        ...(this.data.invitations.length > 0 && {
          invitations: this.data.invitations,
        }),

        // Mark as complete
        complete: true,
      };

      // SINGLE API CALL - Submit all data in one request using apiClient
      const response = await apiClient.fetch("/v1/onboarding/", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      // Clear local data after successful submission
      this.resetData();

      return {
        success: true,
        data: response,
        message: "Onboarding completed successfully",
      };
    } catch (error) {
      throw error;
    }
  }

  /**
   * Get current onboarding status from backend
   */
  async getOnboardingStatus() {
    try {
      const data = await apiClient.fetch("/v1/onboarding/", {
        method: "GET",
      });

      return {
        success: true,
        data,
      };
    } catch (error) {
      throw new Error(error.message || "Failed to fetch onboarding status");
    }
  }

  /**
   * Validate onboarding data before final submission.
   * shortFlow: workspace + company name collected at signup; only ICP + goals here.
   */
  validateData({ shortFlow = true } = {}) {
    const errors = [];

    if (!this.data.company?.name) {
      errors.push("Company name is required");
    }

    if (!shortFlow) {
      if (!this.data.company?.industry) {
        errors.push("Company industry is required");
      }

      if (
        !this.data.company?.company_sizes ||
        this.data.company.company_sizes.length === 0
      ) {
        errors.push("Company size is required");
      }

      if (!this.data.goals?.target_region) {
        errors.push("Target region is required");
      }

      if (!this.data.profile?.job_title) {
        errors.push("Job title is required");
      }
    }

    if (!this.data.profile?.full_name) {
      errors.push("Full name is required");
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  /**
   * Check if user is authenticated
   */
  async isAuthenticated() {
    const token = await apiClient.getAccessToken();
    return !!token;
  }
}

// Export singleton instance
export const onboardingService = new OnboardingService();

export default onboardingService;
