import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** Layouts whose public page opens with bats bursting out of the card. */
export const BAT_INTRO_LAYOUTS = new Set(["template-70", "template-72", "template-73"]);

type Bat = { foreground: boolean; style: CSSProperties };

const CSS = `
.bat-intro-overlay{position:fixed;inset:0;z-index:1000;overflow:hidden;pointer-events:none;contain:strict}
.intro-bat{position:absolute;left:var(--burst-x);top:var(--burst-y);width:var(--bat-width);aspect-ratio:100/64;z-index:1;will-change:transform;transform:translate3d(calc(-50% + var(--sx)),calc(-50% + var(--sy)),0) rotate(var(--heading)) scale(var(--start-scale))}
.intro-bat.bat-foreground{z-index:2}
.bat-flight-running .intro-bat{animation:bat-depth-flight var(--flight-duration) linear var(--delay) both}
.intro-bat svg{display:block;width:100%;height:auto;overflow:visible;fill:#000}
.intro-bat .wing-left,.intro-bat .wing-right{transform-origin:50px 27px}
.bat-flight-running .intro-bat .wing-left{animation:bat-left-flap var(--flap) ease-in-out infinite alternate}
.bat-flight-running .intro-bat .wing-right{animation:bat-right-flap var(--flap) ease-in-out infinite alternate}
@keyframes bat-depth-flight{from{transform:translate3d(calc(-50% + var(--sx)),calc(-50% + var(--sy)),0) rotate(var(--heading)) scale(var(--start-scale))}to{transform:translate3d(calc(-50% + var(--dx)),calc(-50% + var(--dy)),0) rotate(var(--heading)) scale(var(--end-scale))}}
@keyframes bat-left-flap{from{transform:scaleX(1) rotate(-4deg)}to{transform:scaleX(.78) rotate(8deg)}}
@keyframes bat-right-flap{from{transform:scaleX(1) rotate(4deg)}to{transform:scaleX(.78) rotate(-8deg)}}
`;

function BatShape() {
  return (
    <svg viewBox="0 0 100 64" aria-hidden="true">
      <path className="wing-left" d="M49 29C39 21 29 12 10 9l6 14L3 32c13-2 18 2 20 10 9-3 16 0 20 9l8-17Z" />
      <path className="wing-right" d="M51 29C61 21 71 12 90 9l-6 14 13 9c-13-2-18 2-20 10-9-3-16 0-20 9l-8-17Z" />
      <path d="m43 22 1-12 6 6 6-6 1 12c6 5 6 18-1 25l-6 8-6-8c-7-7-7-20-1-25Z" />
    </svg>
  );
}

/** Spreads the bats over the screen around the card, each flying outward past the edge. */
function planFlight(card: DOMRect): { origin: { x: number; y: number }; bats: Bat[] } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const mobile = vw <= 600;
  const count = mobile ? 56 : 84;
  const origin = {
    x: Math.min(vw * 0.6, Math.max(vw * 0.4, card.left + card.width / 2)),
    y: Math.min(vh * 0.55, Math.max(vh * 0.42, card.top + card.height / 2)),
  };
  // Seeded so every visit gets the same, evenly spaced swarm.
  let seed = 2731;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const cols = mobile ? 8 : 12;
  const rows = Math.ceil(count / cols);
  const vmax = Math.max(vw, vh) / 100;
  const bats = Array.from({ length: count }, (_, index) => {
    const foreground = index % 14 === 0;
    const x = ((index % cols) + 0.5 + (rand() - 0.5) * 0.5) / cols * vw;
    const y = (Math.floor(index / cols) + 0.5 + (rand() - 0.5) * 0.5) / rows * vh;
    const sx = x - origin.x;
    const sy = y - origin.y;
    const angle = Math.atan2(sy, sx) + (rand() - 0.5) * 0.75;
    const distance = (95 + rand() * 16) * vmax;
    const width = Math.min(vw * 0.16, mobile ? 46 + rand() * 16 : 62 + rand() * 26) * (foreground ? 1.08 : 1);
    const style = {
      "--sx": `${sx}px`,
      "--sy": `${sy}px`,
      "--dx": `${Math.cos(angle) * distance}px`,
      "--dy": `${Math.sin(angle) * distance}px`,
      "--bat-width": `${width}px`,
      "--heading": `${(rand() - 0.5) * 36}deg`,
      "--start-scale": 0.92 + rand() * 0.1,
      "--end-scale": foreground ? 1.42 : 1.12 + rand() * 0.12,
      "--delay": `${Math.floor(rand() * 100)}ms`,
      "--flight-duration": `${foreground ? 2550 + rand() * 180 : 1900 + rand() * 360}ms`,
      "--flap": `${130 + rand() * 35}ms`,
    } as CSSProperties;
    return { foreground, style };
  });
  return { origin, bats };
}

/**
 * A swarm of bats bursts out from the card and flies off screen. The card stays
 * visible and usable throughout, so it never waits on the animation. Skipped for
 * reduced motion.
 */
export default function BatIntro({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"flying" | "done">(enabled ? "flying" : "done");
  const [plan, setPlan] = useState<ReturnType<typeof planFlight> | null>(null);
  const [running, setRunning] = useState(false);
  const cleared = useRef(0);

  useLayoutEffect(() => {
    if (phase !== "flying" || plan || !cardRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPhase("done");
      return;
    }
    setPlan(planFlight(cardRef.current.getBoundingClientRect()));
  }, [phase, plan]);

  useEffect(() => {
    if (!plan) return;
    const frame = requestAnimationFrame(() => setRunning(true));
    // Remove the overlay even if the animation does not run.
    const fallback = window.setTimeout(() => setPhase("done"), 6000);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
    };
  }, [plan]);

  const onBatEnd = (event: React.AnimationEvent) => {
    if (event.animationName !== "bat-depth-flight" || !plan) return;
    cleared.current += 1;
    if (cleared.current >= plan.bats.length) setPhase("done");
  };

  return (
    <>
      {enabled ? <style>{CSS}</style> : null}
      <div ref={cardRef}>{children}</div>
      {plan && phase !== "done" ? (
        <div
          className={`bat-intro-overlay${running ? " bat-flight-running" : ""}`}
          style={{ "--burst-x": `${plan.origin.x}px`, "--burst-y": `${plan.origin.y}px` } as CSSProperties}
          onAnimationEnd={onBatEnd}
          aria-hidden="true"
        >
          {plan.bats.map((bat, index) => (
            <span key={index} className={`intro-bat${bat.foreground ? " bat-foreground" : ""}`} style={bat.style}>
              <BatShape />
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}
