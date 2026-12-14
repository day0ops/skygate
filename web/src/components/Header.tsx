import type { Meta } from "../types";
import { VersionBadge } from "./VersionBadge";

interface HeaderProps {
  meta: Meta | null;
}

/**
 * Top-left glass panel with the SKYGATE wordmark and the deployment's version badge.
 * @param meta deployment metadata, or null while loading
 */
export function Header({ meta }: HeaderProps) {
  return (
    <header id="brand" className="panel">
      <h1>SKYGATE</h1>
      <VersionBadge meta={meta} />
    </header>
  );
}
