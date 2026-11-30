# Onboarding Components

This directory contains all components related to the user onboarding flow.

## Overview

The onboarding system is designed as a multi-step process to guide new users through setting up their workspace. Each step is a separate, reusable component, and they are orchestrated by the **OnboardingFlow** parent component.

## Architecture

### OnboardingFlow (Parent Component)

**Location**: `components/onboarding/index.tsx`

The main component that manages the entire onboarding flow. It handles:

- Step progression and navigation
- State management across all steps
- API calls for each step
- Authentication checks
- Loading states
- Success/error notifications
- Redirect after completion

**Usage**:

```jsx
import OnboardingFlow from "@/components/onboarding";

export default function OnboardingPage() {
  return <OnboardingFlow />;
}
```

The OnboardingFlow component is self-contained and requires no props - it manages everything internally using Next.js router and NextAuth session.

---

## Step Components

Each step is a separate component that can be used independently or as part of the OnboardingFlow.

### 1. CompanyCreation

**Purpose**: First step in onboarding - allows the first user in a workspace to create their company profile.

**Location**: `components/onboarding/CompanyCreation.jsx`

**Props**:

- `onComplete` (Function, required): Callback when company creation is successful. Receives form data as parameter.
- `onSkip` (Function, optional): Callback to skip this step.
- `loading` (Boolean, optional): External loading state from parent component.

**Form Fields**:

- Company Name (required)
- Industry (required) - Dropdown selection
- Company Size (required) - Dropdown selection
- Website (optional) - URL validation

**Features**:

- ✅ Form validation with real-time error feedback
- ✅ Beautiful, modern UI with gradient backgrounds
- ✅ Responsive design (mobile-friendly)
- ✅ Loading states and disabled inputs during submission
- ✅ Progress indicator showing step 1 of 3
- ✅ Accessible form elements with proper labels
- ✅ Skip option for flexibility

**Example Usage**:

```jsx
import { CompanyCreation } from "@/components/onboarding";

function OnboardingPage() {
  const handleComplete = async (formData) => {
    // formData contains: { companyName, industry, companySize, website }
    const response = await createCompany(formData);
    // Move to next step
  };

  const handleSkip = () => {
    // Skip to next step
    setCurrentStep(2);
  };

  return (
    <CompanyCreation
      onComplete={handleComplete}
      onSkip={handleSkip}
      loading={false}
    />
  );
}
```

---

### 2. ProfileSetup

**Purpose**: Second step in onboarding - allows users to complete their personal profile with name, role, and optional photo.

**Location**: `components/onboarding/ProfileSetup.jsx`

**Props**:

- `onComplete` (Function, required): Callback when profile setup is successful. Receives form data as parameter.
- `onBack` (Function, required): Callback to go back to previous step.
- `initialData` (Object, optional): Pre-filled data from session (firstName, lastName, email, photoUrl).
- `loading` (Boolean, optional): External loading state from parent component.

**Form Fields**:

- Profile Photo (optional) - Image upload with preview
- First Name (required)
- Last Name (required)
- Role (required) - Dropdown selection

**Features**:

- ✅ Image upload with preview and remove functionality
- ✅ File validation (type: JPEG, PNG, GIF, WebP; size: max 5MB)
- ✅ Circular image preview
- ✅ Form validation with real-time error feedback
- ✅ Beautiful, modern UI matching CompanyCreation style
- ✅ Responsive design (mobile-friendly)
- ✅ Loading states and disabled inputs during submission
- ✅ Progress indicator showing step 2 of 3
- ✅ Back button to return to previous step
- ✅ Accessible form elements with proper labels

**Example Usage**:

```jsx
import { ProfileSetup } from "@/components/onboarding";

function OnboardingPage() {
  const handleComplete = async (formData) => {
    // formData contains: { firstName, lastName, role, photo (File object or null) }
    const apiFormData = new FormData();
    apiFormData.append("first_name", formData.firstName);
    apiFormData.append("last_name", formData.lastName);
    apiFormData.append("role", formData.role);
    if (formData.photo) {
      apiFormData.append("photo", formData.photo);
    }

    const response = await updateProfile(apiFormData);
    // Move to next step or complete onboarding
  };

  const handleBack = () => {
    setCurrentStep(1);
  };

  return (
    <ProfileSetup
      onComplete={handleComplete}
      onBack={handleBack}
      initialData={{
        firstName: session?.user?.first_name,
        lastName: session?.user?.last_name,
        email: session?.user?.email,
      }}
      loading={false}
    />
  );
}
```

---

### 3. CalendarIntegration

**Purpose**: Third step in onboarding - allows users to connect their Google or Outlook calendar for event synchronization.

**Location**: `components/onboarding/CalendarIntegration.jsx`

**Props**:

- `onComplete` (Function, required): Callback when calendar integration is complete. Receives form data as parameter.
- `onSkip` (Function, optional): Callback to skip this step.
- `onBack` (Function, required): Callback to go back to previous step.
- `loading` (Boolean, optional): External loading state from parent component.

**Features**:

- ✅ Google Calendar OAuth integration
- ✅ Microsoft Outlook OAuth integration
- ✅ Connection status display with visual indicators
- ✅ Support for connecting both calendars simultaneously
- ✅ OAuth callback handling
- ✅ Beautiful card-based UI for each provider
- ✅ Provider logos and branding
- ✅ Real-time connection status updates
- ✅ Error handling for failed connections
- ✅ Loading states during OAuth flow
- ✅ Progress indicator showing step 3 of 3
- ✅ Skip option to complete onboarding without calendar
- ✅ Back button to return to previous step
- ✅ Informational message about connecting multiple calendars

**Example Usage**:

```jsx
import { CalendarIntegration } from "@/components/onboarding";

function OnboardingPage() {
  const handleComplete = async (formData) => {
    // formData contains: { connectedProviders: ['google', 'microsoft'] }
    // Complete onboarding
    router.push("/dashboard");
  };

  const handleSkip = () => {
    // Skip calendar connection
    router.push("/dashboard");
  };

  const handleBack = () => {
    setCurrentStep(2);
  };

  return (
    <CalendarIntegration
      onComplete={handleComplete}
      onSkip={handleSkip}
      onBack={handleBack}
      loading={false}
    />
  );
}
```

**OAuth Flow**:

1. User clicks "Connect" button for Google or Outlook
2. API call to `/auth/calendar/connect/` returns OAuth URL
3. User is redirected to provider's authorization page
4. After authorization, provider redirects back with code
5. Component handles callback and completes connection
6. Connection status is updated and displayed

**API Requirements**:

- `POST /auth/calendar/connect/` - Initiate OAuth flow
- `GET /auth/calendar/status/?workspace_id=<id>` - Get connection status
- OAuth callback handling endpoint

---

### 4. TeamMemberInvite

**Purpose**: Fourth step in onboarding - allows users to invite team members by email.

**Location**: `components/onboarding/TeamMemberInvite.jsx`

**Props**:

- `onComplete` (Function, required): Callback when invitations are sent. Receives array of emails.
- `onSkip` (Function, required): Callback to skip this step.
- `onBack` (Function, required): Callback to go back to previous step.
- `loading` (Boolean, optional): External loading state.

**Features**:

- ✅ Email validation regex
- ✅ Multiple email entry
- ✅ Duplicate email check
- ✅ Visual list of added emails ('chips') with remove option
- ✅ Loading state handling
- ✅ Progress indicator showing step 4 of 4
- ✅ Back and Skip navigation

**Example Usage**:

```jsx
// In OnboardingFlow
<TeamMemberInvite
  onComplete={handleTeamInvite}
  onSkip={handleSkipTeamInvite}
  onBack={() => setCurrentStep(3)}
  loading={loading}
/>
```

---

## Future Components

### 5. OnboardingComplete (Planned)

- Success message
- Quick tour of features
- Redirect to dashboard

## Integration with Pages

The onboarding flow is now fully contained in the `OnboardingFlow` component (`components/onboarding/index.tsx`).

The page file (`/pages/onboarding/index.tsx`) is now very simple:

```jsx
import OnboardingFlow from "@/components/onboarding";

export default function OnboardingPage() {
  return <OnboardingFlow />;
}
```

This architecture provides:

- **Separation of concerns**: Business logic in components, routing in pages
- **Reusability**: OnboardingFlow can be used in multiple places if needed
- **Testability**: Components can be tested independently
- **Maintainability**: All onboarding logic is in one place

## Styling

All components use:

- **Tailwind CSS** for styling
- **shadcn/ui components** (Card, Input, Label, Button)
- **Consistent color scheme**: Indigo/Purple gradients
- **Responsive design**: Mobile-first approach
- **Consistent spacing and typography**

## Best Practices

1. **Component Isolation**: Each onboarding step is a separate component
2. **Prop Validation**: Components document their props with JSDoc comments
3. **Error Handling**: Comprehensive validation and error messages
4. **Accessibility**: Proper labels, ARIA attributes, and keyboard navigation
5. **Loading States**: Visual feedback during async operations
6. **Responsive Design**: Works on all screen sizes
7. **File Handling**: Proper validation for image uploads

## API Integration

All API calls are handled in the `OnboardingFlow` component (`components/onboarding/index.tsx`).

### Company Creation

Update the `handleCompanyCreation` function in `components/onboarding/index.tsx`:

```javascript
const handleCompanyCreation = async (formData) => {
  setLoading(true);

  try {
    const response = await fetch("/api/companies", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify({
        name: formData.companyName,
        industry: formData.industry,
        size: formData.companySize,
        website: formData.website,
      }),
    });

    if (!response.ok) {
      throw new Error("Failed to create company");
    }

    const data = await response.json();
    toast.success("Company created successfully!");

    // Move to next step
    setCurrentStep(2);
  } catch (error) {
    toast.error(error.message);
    throw error;
  } finally {
    setLoading(false);
  }
};
```

### Profile Setup

Update the `handleProfileSetup` function in `components/onboarding/index.tsx`:

```javascript
const handleProfileSetup = async (formData) => {
  setLoading(true);

  try {
    // Create FormData for file upload
    const apiFormData = new FormData();
    apiFormData.append("first_name", formData.firstName);
    apiFormData.append("last_name", formData.lastName);
    apiFormData.append("role", formData.role);

    // Add photo if provided
    if (formData.photo) {
      apiFormData.append("photo", formData.photo);
    }

    const response = await fetch("/api/users/profile", {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        // Don't set Content-Type - browser will set it with boundary for FormData
      },
      body: apiFormData,
    });

    if (!response.ok) {
      throw new Error("Failed to update profile");
    }

    const data = await response.json();
    toast.success("Profile updated successfully!");

    // Complete onboarding
    router.push("/dashboard");
  } catch (error) {
    toast.error(error.message);
    throw error;
  } finally {
    setLoading(false);
  }
};
```

## Testing

### Test Company Creation

1. Log in as a new user
2. You should be redirected to `/onboarding`
3. Fill in company details
4. Click "Continue" or "Skip for now"
5. Verify data is sent to backend (check Network tab)
6. Confirm navigation to Profile Setup

### Test Profile Setup

1. Complete Company Creation step
2. Upload a profile photo (test validation with wrong file types/sizes)
3. Fill in name and role
4. Click "Continue"
5. Verify FormData is sent correctly with photo
6. Confirm redirect to dashboard

### Test Navigation

1. Complete step 1, move to step 2
2. Click "Back" button
3. Verify you return to step 1 with data preserved
4. Complete both steps successfully

## Customization

### Adding New Fields

To add fields to any component:

1. Add to `formData` state
2. Add to `handleChange` function
3. Add validation in `validateForm`
4. Add JSX for the input field
5. Update the `onComplete` callback signature

### Changing Styles

All components use Tailwind classes. Key colors:

- Primary: `indigo-600`, `purple-600`
- Backgrounds: `indigo-50`, `purple-50`
- Borders: `border-border/70`
- Destructive: `destructive` (for errors)

### Adding New Steps

1. Create new component in `components/onboarding/`
2. Export from `index.js`
3. Add case in `renderStep()` in `/pages/onboarding/index.tsx`
4. Update progress indicators in all components
5. Add handler function in onboarding page

## Dependencies

- React 18+
- Next.js 16+
- Tailwind CSS
- shadcn/ui components (Card, Input, Label, Button)
- next-auth (for session management)
- react-hot-toast (for notifications)

## File Structure

```
components/onboarding/
├── index.tsx                  # OnboardingFlow parent component (orchestrates all steps)
├── CompanyCreation.jsx        # Step 1: Company setup
├── ProfileSetup.jsx           # Step 2: Profile completion
├── CalendarIntegration.jsx    # Step 3: Calendar connection
└── README.md                  # This file

pages/onboarding/
└── index.tsx                  # Page that renders OnboardingFlow component
```

## Progress Indicators

Each component shows a progress indicator at the bottom:

- Step 1: First dot filled (indigo-600)
- Step 2: Second dot filled (indigo-600), first dot lighter (indigo-400)
- Step 3: Third dot filled (when implemented)

Update these when adding new steps to maintain consistency.
