import { useEffect, useState } from "react";

const STEPS = [
  { id: 0, label: "Basic Details" },
  { id: 1, label: "Date & Location" },
  { id: 2, label: "Goals" },
  { id: 3, label: "Team" },
  { id: 4, label: "Additional Info" },
  { id: 5, label: "Landing Page" },
  { id: 6, label: "Follow-up Emails" },
];

interface EventFormSidebarProps {
  currentStep: number;
  setCurrentStep: (step: number) => void;
  hasCustomFields?: boolean;
  isEditMode?: boolean;
}

export function EventFormSidebar({
  currentStep,
  setCurrentStep,
  hasCustomFields = false,
  isEditMode = false,
}: EventFormSidebarProps) {
  const [scrollProgress, setScrollProgress] = useState(0);

  const visibleSteps = STEPS.filter((step) => {

    // Hide Additional Info when no custom fields
    if (step.id === 4 && !hasCustomFields) return false;

    // Hide Landing Page in edit mode
    if (step.label === "Landing Page" && isEditMode) return false;

    return true;
  })

  useEffect(() => {
    const scrollContainer = document.getElementById("scroll-container");
    if (!scrollContainer) return;

    const handleScroll = () => {
      const sections = visibleSteps
        .map((step) => document.getElementById(`section-${step.id}`))
        .filter(Boolean);

      if (sections.length === 0) return;

      const scrollTop = scrollContainer.scrollTop;
      const maxScroll = scrollContainer.scrollHeight - scrollContainer.clientHeight;

      // Find the current active section based on which one is most visible
      let activeSectionId = visibleSteps[0].id;
      let maxVisibility = 0;

      const containerRect = scrollContainer.getBoundingClientRect();

      sections.forEach((section) => {
        const rect = section.getBoundingClientRect();

        // Calculate how much of the section is visible
        const visibleTop = Math.max(rect.top, containerRect.top);
        const visibleBottom = Math.min(rect.bottom, containerRect.bottom);
        const visibleHeight = Math.max(0, visibleBottom - visibleTop);

        if (visibleHeight > maxVisibility) {
          maxVisibility = visibleHeight;
          const idMatch = section.id.match(/section-(\d+)/);
          if (idMatch) { activeSectionId = parseInt(idMatch[1]); }
        }
      });

      // ✅ FORCE last step when near bottom
      const lastStepId = visibleSteps[visibleSteps.length - 1]?.id;

      let finalStepId = activeSectionId;

      if (scrollTop >= maxScroll - 20) {
        finalStepId = lastStepId;
      }

      setCurrentStep(finalStepId);

      // Calculate scroll progress based on active section
      if (maxScroll > 0) {
        let progress = scrollTop / maxScroll;

        // ✅ Force full progress at last step
        if (finalStepId === lastStepId) {
          progress = 1;
        }

        setScrollProgress(Math.max(0, Math.min(1, progress)));
      }
    };

    scrollContainer.addEventListener("scroll", handleScroll);
    handleScroll(); // Initial call

    return () => scrollContainer.removeEventListener("scroll", handleScroll);
  }, [setCurrentStep, visibleSteps]);

  const scrollToSection = (id: number) => {
    const element = document.getElementById(`section-${id}`);
    const scrollContainer = document.getElementById("scroll-container");

    if (element && scrollContainer) {
      const elementTop = element.offsetTop;
      scrollContainer.scrollTo({
        top: elementTop - 100,
        behavior: "smooth",
      });
    }
  };

  return (
    <div className="flex flex-col py-6 pl-6 pr-4 space-y-8 z-20 min-h-full w-64 flex-shrink-0">
      <div className="relative flex-1">
        {/* Calculate the actual height based on number of steps */}
        <div
          className="absolute left-0 top-2 w-[2px] bg-gray-200 rounded-full"
          style={{ height: `${(visibleSteps.length - 1) * 48 + 20}px` }}
        />

        {/* Dynamic progress line based on scroll */}
        <div
          className="absolute left-0 top-2 w-[2px] bg-primary rounded-full transition-all duration-300 ease-out"
          style={{
            height: `${scrollProgress * ((visibleSteps.length - 1) * 48 + 20)
              }px`,
          }}
        />

        <nav className="relative space-y-8 pl-4">
          {visibleSteps.map((step) => {
            const isActive = currentStep === step.id;
            const isPassed = currentStep > step.id;

            return (
              <button
                key={step.id}
                onClick={() => scrollToSection(step.id)}
                className="flex items-start group w-full text-left outline-none relative"
              >
                {/* Label */}
                <div className="flex-1">
                  <p
                    className={`text-sm font-semibold transition-all duration-300 ${isActive
                      ? "text-primary"
                      : isPassed
                        ? "text-gray-700"
                        : "text-gray-400 group-hover:text-gray-600"
                      }`}
                  >
                    {step.label}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
