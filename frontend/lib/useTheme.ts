import { useEffect, useState } from "react";
import { ThemeMode, getStoredTheme, applyTheme } from "./theme";

/**
 * Light by default. Dark mode only when the user picks it explicitly; the OS
 * colour-scheme preference is ignored ("system" resolves to light).
 */
export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const stored = getStoredTheme();
    setThemeState(stored);
    applyTheme(stored);

    const handleThemeEvent = (e: CustomEvent<ThemeMode>) => {
      if (e.detail) {
        setThemeState(e.detail);
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === "pana_theme" && e.newValue) {
        const next = e.newValue as ThemeMode;
        setThemeState(next);
        applyTheme(next);
      }
    };

    window.addEventListener("pana-theme-change" as any, handleThemeEvent);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("pana-theme-change" as any, handleThemeEvent);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const setTheme = (newTheme: ThemeMode) => {
    setThemeState(newTheme);
    try {
      localStorage.setItem("pana_theme", newTheme);
    } catch {}
    applyTheme(newTheme);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("pana-theme-change", { detail: newTheme }),
      );
    }
  };

  const resolvedTheme: "light" | "dark" =
    mounted && theme === "dark" ? "dark" : "light";

  return {
    theme,
    setTheme,
    resolvedTheme,
    mounted,
  };
}
