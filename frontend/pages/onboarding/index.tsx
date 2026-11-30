import { useEffect } from "react";
import OnboardingFlow from "@/components/onboarding";

/**
 * Onboarding Page
 *
 * This page renders the onboarding flow for new users.
 * All onboarding logic is handled by the OnboardingFlow component.
 */
export default function OnboardingPage() {
    useEffect(() => {
        document.documentElement.classList.add("onboarding-page");
        return () =>
            document.documentElement.classList.remove("onboarding-page");
    }, []);

    return <OnboardingFlow />;
}
