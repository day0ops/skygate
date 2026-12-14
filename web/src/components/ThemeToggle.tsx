import type { Theme } from "../hooks/useTheme";

interface ThemeToggleProps {
  theme: Theme;
  onToggle: () => void;
}

/** Button that switches between the dark and light themes; its label names the target theme. */
export function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const target = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className="theme-toggle" aria-label={`Switch to ${target} theme`} onClick={onToggle}>
      {theme === "dark" ? "☀" : "☾"}
    </button>
  );
}
