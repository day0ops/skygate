import { useCallback, useLayoutEffect, useState } from "react";

export type Theme = "dark" | "light";

// Keep in sync with the inline theme script in index.html.
const STORAGE_KEY = "skygate-theme";

function initialTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // Storage can be blocked (privacy modes); fall through to the system preference.
  }
  if (typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

/**
 * Tracks the active color theme and mirrors it to `<html data-theme>`.
 * The initial value comes from localStorage, then the system preference, then dark.
 * @returns the current theme and a `toggle` that flips it and persists the choice.
 */
export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  // index.html sets the initial theme before the bundle loads; this keeps it in sync after toggles.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggle = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Persistence is best effort; the in-memory theme still applies.
    }
  }, [theme]);

  return { theme, toggle };
}
