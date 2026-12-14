import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoProjection } from "d3-geo";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import { diffStatuses, RIPPLE_DURATION_MS, type Ripple } from "../motion/statusEffects";
import type { Airport, Flight, FlightStatus } from "../types";
import { SNAPSHOT_GRACE_MS } from "../motion/snapshotGrace";

interface FlightEffectsProps {
  projection: GeoProjection;
  flights: Map<string, Flight>;
  airports: Airport[];
  /** Date.now() of the latest socket open; transitions just after it are snapshot replays, not events. */
  connectedAt: number;
}

/** Slack past a ripple's delay plus animation before the fallback drops it, for when animationend never fires. */
const RIPPLE_FALLBACK_MARGIN_MS = 250;

/** A ripple tagged with a per-emission id, since a flight can re-enter a status (e.g. set again via the ops API). */
interface ActiveRipple extends Ripple {
  id: number;
}

/**
 * Expanding rings at airports when a flight changes status. Rings remove themselves when their
 * CSS animation ends, or after a fallback timeout (hidden tabs never fire animationend).
 * Emits nothing under prefers-reduced-motion, in a hidden tab, or right after a (re)connect.
 * @param projection projection from createProjection
 * @param flights latest flight state keyed by id
 * @param airports known airports
 * @param connectedAt Date.now() of the latest socket open
 */
export function FlightEffects({ projection, flights, airports, connectedAt }: FlightEffectsProps) {
  const reduced = usePrefersReducedMotion();
  const airportsByCode = useMemo(() => new Map(airports.map((a) => [a.code, a])), [airports]);
  const prevStatuses = useRef(new Map<string, FlightStatus>());
  const nextId = useRef(0);
  const [active, setActive] = useState<ActiveRipple[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  function remove(id: number) {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setActive((current) => current.filter((r) => r.id !== id));
  }

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);

  useEffect(() => {
    const quiet = reduced || document.hidden || Date.now() - connectedAt < SNAPSHOT_GRACE_MS;
    const fresh = quiet ? [] : diffStatuses(prevStatuses.current, flights, airportsByCode);
    prevStatuses.current = new Map(Array.from(flights.values(), (f) => [f.id, f.status]));
    if (reduced) setActive((current) => (current.length ? [] : current));
    if (fresh.length === 0) return;
    const added = fresh.map((r) => ({ ...r, id: nextId.current++ }));
    for (const ripple of added) {
      const ttl = ripple.delayMs + RIPPLE_DURATION_MS + RIPPLE_FALLBACK_MARGIN_MS;
      timers.current.set(ripple.id, setTimeout(() => remove(ripple.id), ttl));
    }
    setActive((current) => [...current, ...added]);
    // connectedAt is read only to gate this pass; a reconnect alone must not re-run it.
  }, [flights, airportsByCode, reduced]);

  return (
    <g className="effects" mask="url(#sphere-fade)">
      {active.map((ripple) => {
        const point = projection([ripple.lon, ripple.lat]);
        if (!point) return null;
        return (
          <circle
            key={`${ripple.id}-${ripple.key}`}
            className={`ripple ripple-${ripple.kind}`}
            cx={point[0]}
            cy={point[1]}
            r={4}
            style={ripple.delayMs > 0 ? { animationDelay: `${ripple.delayMs}ms` } : undefined}
            onAnimationEnd={() => remove(ripple.id)}
          />
        );
      })}
    </g>
  );
}
