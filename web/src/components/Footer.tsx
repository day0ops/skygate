import type { Meta } from "../types";

interface FooterProps {
  meta: Meta | null;
}

/**
 * Muted build version pinned to the bottom-right corner; renders nothing until meta loads.
 * @param meta deployment metadata, or null while loading
 */
export function Footer({ meta }: FooterProps) {
  if (!meta) return null;

  return <footer id="build-version">BUILD {meta.buildVersion}</footer>;
}
