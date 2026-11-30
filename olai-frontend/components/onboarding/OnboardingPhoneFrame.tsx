import type { ReactNode } from "react";

/**
 * iPhone-style chrome around the live onboarding card preview.
 * Sized by its children so the frame grows as the card grows.
 * Proportions follow the 323×634 mock: thin black bezel, large inner radius.
 */
export function OnboardingPhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="relative mx-auto w-full max-w-[380px]">
      <div className="relative mx-auto w-[calc(100%-8px)]">
        <span
          aria-hidden
          className="absolute -left-[3px] top-[18%] z-20 h-6 w-[3px] rounded-l-[1.5px] bg-[#1a1a1c]"
        />
        <span
          aria-hidden
          className="absolute -left-[3px] top-[25%] z-20 h-10 w-[3px] rounded-l-[1.5px] bg-[#1a1a1c]"
        />
        <span
          aria-hidden
          className="absolute -right-[3px] top-[23%] z-20 h-12 w-[3px] rounded-r-[1.5px] bg-[#1a1a1c]"
        />

        <div className="relative rounded-[2.75rem] bg-[#111111] p-[8px] shadow-[0_18px_40px_rgba(0,0,0,0.18)] ring-1 ring-white/10">
          <div className="relative overflow-hidden rounded-[2.2rem] bg-white [&>div>div>*]:!rounded-none [&>div>div>*]:!border-0 [&>div>div>*]:!shadow-none">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
