const GROUPS = [
  { label: "Boarding", color: "var(--status-ground)" },
  { label: "Airborne", color: "var(--status-airborne)" },
  { label: "Delayed / Holding", color: "var(--status-amber)" },
  { label: "Landed", color: "var(--status-landed)" },
  { label: "Cancelled", color: "var(--status-cancelled)" },
];

/** Bottom-left glass panel explaining what each flight status colour on the map means. */
export function ColorLegend() {
  return (
    <ul id="legend" className="panel" aria-label="Flight status colours">
      {GROUPS.map((group) => (
        <li key={group.label}>
          <span className="legend-swatch" style={{ backgroundColor: group.color }} />
          {group.label}
        </li>
      ))}
    </ul>
  );
}
