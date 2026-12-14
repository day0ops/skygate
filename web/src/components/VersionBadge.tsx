import type { CSSProperties } from "react";
import type { Meta } from "../types";

const BADGE_COLOR: Record<string, string> = {
  green: "var(--status-landed)",
  red: "var(--status-cancelled)",
};
const DEFAULT_BADGE_COLOR = "var(--status-airborne)";

interface VersionBadgeProps {
  meta: Meta | null;
}

/**
 * Pill showing the deployment's version and colour, tinted to match; shows a loading state while meta is null.
 * @param meta deployment metadata, or null while loading
 */
export function VersionBadge({ meta }: VersionBadgeProps) {
  const label = meta ? `${meta.version} · ${meta.color.toUpperCase()}` : "LOADING…";
  const color = meta ? (BADGE_COLOR[meta.color] ?? DEFAULT_BADGE_COLOR) : DEFAULT_BADGE_COLOR;
  const style = { "--badge-color": color } as CSSProperties;

  return (
    <span className="badge" style={style}>
      {label}
    </span>
  );
}
