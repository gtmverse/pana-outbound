export type ThemeMode = "light" | "dark" | "system";

const THEME_STORAGE_KEY = "pana_theme";

export function getStoredTheme(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === "light" || val === "dark" || val === "system") return val;
  } catch {}
  return "system";
}

export function applyTheme(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  // thalir is light by default: only an explicit "dark" choice turns dark mode
  // on. "system" (and no stored choice) stays light whatever the OS says.
  const resolved = mode === "dark" ? "dark" : "light";
  const root = document.documentElement;
  if (resolved === "dark") {
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.style.colorScheme = "light";
  }
}
