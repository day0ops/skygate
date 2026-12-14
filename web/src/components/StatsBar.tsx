import type { Theme } from "../hooks/useTheme";
import { ThemeToggle } from "./ThemeToggle";

interface StatsBarProps {
  activeFlights: number;
  eventsPerSecond: number;
  holding: number;
  theme: Theme;
  onToggleTheme: () => void;
}

/**
 * Top-right glass panel with the live flight counters and the theme toggle.
 * @param activeFlights flights that have not landed or been cancelled
 * @param eventsPerSecond flight updates received in the last second
 * @param holding flights currently in a holding pattern
 * @param theme active theme, passed to the toggle
 * @param onToggleTheme called when the toggle is clicked
 */
export function StatsBar({ activeFlights, eventsPerSecond, holding, theme, onToggleTheme }: StatsBarProps) {
  const stats = [
    { label: "Active", value: activeFlights },
    { label: "Events/s", value: eventsPerSecond },
    { label: "Holding", value: holding },
  ];
  return (
    <section id="stats" className="panel" aria-label="Flight stats">
      <dl>
        {stats.map((stat) => (
          <div key={stat.label} className="stat">
            <dt>{stat.label}</dt>
            <dd>{stat.value}</dd>
          </div>
        ))}
      </dl>
      <ThemeToggle theme={theme} onToggle={onToggleTheme} />
    </section>
  );
}
