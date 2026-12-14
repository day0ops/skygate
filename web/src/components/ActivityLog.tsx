import { useLayoutEffect, useRef } from "react";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import { SNAPSHOT_GRACE_MS } from "../motion/snapshotGrace";
import type { LogEntry } from "../types";

interface ActivityLogProps {
  entries: LogEntry[];
  /** Date.now() at the latest socket open; rows first seen right after it are a snapshot and do not animate. */
  connectedAt: number;
}

/**
 * Renders the live activity panel. Rows that were not in the previous render
 * slide in with a status-coloured glow, and existing rows ease down (FLIP) to
 * make room.
 * @param entries log entries, newest first
 * @param connectedAt latest socket open time, used to skip the snapshot burst
 */
export function ActivityLog({ entries, connectedAt }: ActivityLogProps) {
  const reduced = usePrefersReducedMotion();
  const rowRefs = useRef(new Map<number, HTMLLIElement>());
  const prevTops = useRef(new Map<number, number>());
  const knownIds = useRef<Set<number> | null>(null);
  const enteredIds = useRef(new Set<number>());

  // Entered rows keep their class so unrelated parent re-renders do not cut the animation short.
  const live = Date.now() - connectedAt >= SNAPSHOT_GRACE_MS;
  const ids = new Set(entries.map((e) => e.id));
  if (knownIds.current !== null && live) {
    for (const id of ids) {
      if (!knownIds.current.has(id)) enteredIds.current.add(id);
    }
  }
  for (const id of enteredIds.current) {
    if (!ids.has(id)) enteredIds.current.delete(id);
  }
  knownIds.current = ids;

  useLayoutEffect(() => {
    const moved: HTMLLIElement[] = [];
    const tops = new Map<number, number>();
    rowRefs.current.forEach((row, id) => {
      const top = row.offsetTop;
      tops.set(id, top);
      const prev = prevTops.current.get(id);
      // Hidden tabs pause rAF, so frames queued there would pile up until the tab is shown.
      if (reduced || document.hidden || prev === undefined || prev === top) return;
      row.style.transition = "none";
      row.style.transform = `translateY(${prev - top}px)`;
      moved.push(row);
    });
    prevTops.current = tops;

    if (moved.length === 0) return;
    // Flush the inverted position so clearing it next frame transitions instead of being coalesced.
    void moved[0].offsetHeight;
    // Not cancelled on re-run: a cancelled frame would leave rows stuck at their inverted offset.
    requestAnimationFrame(() => {
      moved.forEach((row) => {
        row.style.transition = "";
        row.style.transform = "";
      });
    });
  }, [entries, reduced]);

  return (
    <aside id="log" className="panel">
      <h2>Live activity</h2>
      <ul id="log-list">
        {entries.map((entry) => (
          <li
            key={entry.id}
            ref={(el) => {
              if (el) rowRefs.current.set(entry.id, el);
              else rowRefs.current.delete(entry.id);
            }}
            className={enteredIds.current.has(entry.id) ? `log-enter status-${entry.status}` : undefined}
          >
            <span className="log-time">{entry.time}</span>
            <span className="log-flight">
              {entry.flightNumber} {entry.originCode}→{entry.destinationCode}
            </span>
            <span className={`pill status-${entry.status}`}>{entry.status}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
