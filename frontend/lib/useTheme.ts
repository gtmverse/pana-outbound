import { useEffect, useState } from "react";
import { ThemeMode, getStoredTheme, applyTheme, getSystemTheme } from "./theme";

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>("system");
  const [systemDark, setSystemDark] = useState<boolean>(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const stored = getStoredTheme();
    setThemeState(stored);
    applyTheme(stored);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(media.matches);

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

    const listener = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches);
      if (getStoredTheme() === "system") {
        applyTheme("system");
      }
    };
    if (media.addEventListener) {
      media.addEventListener("change", listener);
    } else {
      media.addListener(listener);
    }

    return () => {
      window.removeEventListener("pana-theme-change" as any, handleThemeEvent);
      window.removeEventListener("storage", handleStorage);
      if (media.removeEventListener) {
        media.removeEventListener("change", listener);
      } else {
        media.removeListener(listener);
      }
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

  const resolvedTheme =
    !mounted
      ? "light"
      : theme === "system"
      ? (systemDark ? "dark" : "light")
      : theme;

  return {
    theme,
    setTheme,
    resolvedTheme,
    mounted,
  };
}
