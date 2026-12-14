import { useEffect, useRef, useState } from "react";
import { SNAPSHOT_GRACE_MS } from "../motion/snapshotGrace";
import type { Flight, FlightStatus, FlightUpdateMessage, LogEntry } from "../types";

const RECONNECT_DELAY_MS = 2000;
const TERMINAL_REMOVAL_DELAY_MS = 8000;
const LOG_CAP = 30;
const RPS_INTERVAL_MS = 1000;

function formatClock(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export interface FlightSocketState {
  flights: Map<string, Flight>;
  log: LogEntry[];
  eventsPerSecond: number;
  /** Date.now() at the latest socket open, 0 before the first. */
  connectedAt: number;
}

/**
 * Connects to /ws/flights, reconnecting 2s after any close, and keeps
 * flight state, a capped activity log of status changes, and an
 * events-per-second rate updated as flight_update messages arrive.
 * Landed and cancelled flights are removed 8s after their final update.
 * A reconnect clears local flights because the server replays a full snapshot on connect.
 * Last-seen statuses survive a reconnect so the replay only logs real changes; ids that
 * do not reappear within the snapshot grace are forgotten.
 * @returns the current flights, activity log, events-per-second rate, and last connect time.
 */
export function useFlightSocket(): FlightSocketState {
  const [flights, setFlights] = useState<Map<string, Flight>>(new Map());
  const [log, setLog] = useState<LogEntry[]>([]);
  const [eventsPerSecond, setEventsPerSecond] = useState(0);
  const [connectedAt, setConnectedAt] = useState(0);
  const removalTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const lastStatusRef = useRef<Map<string, FlightStatus>>(new Map());
  const logIdRef = useRef(0);
  const eventCountRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let socket: WebSocket | undefined;
    let hasOpened = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    // Ids known before the latest reconnect that the snapshot has not replayed yet.
    let unreplayed = new Set<string>();
    const removalTimers = removalTimersRef.current;
    const lastStatus = lastStatusRef.current;

    function connect() {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${proto}://${location.host}/ws/flights`);

      socket.onopen = () => {
        if (hasOpened) {
          removalTimers.forEach(clearTimeout);
          removalTimers.clear();
          unreplayed = new Set(lastStatus.keys());
          clearTimeout(graceTimer);
          graceTimer = setTimeout(() => {
            unreplayed.forEach((id) => lastStatus.delete(id));
            unreplayed.clear();
          }, SNAPSHOT_GRACE_MS);
          setFlights(new Map());
        }
        hasOpened = true;
        setConnectedAt(Date.now());
      };

      socket.onmessage = (event) => {
        const msg = JSON.parse(event.data) as FlightUpdateMessage;
        if (msg.type !== "flight_update") return;
        const incoming = msg.flight;
        unreplayed.delete(incoming.id);

        setFlights((prev) => {
          const next = new Map(prev);
          next.set(incoming.id, incoming);
          return next;
        });

        if (incoming.status === "landed" || incoming.status === "cancelled") {
          const existing = removalTimers.get(incoming.id);
          if (existing) clearTimeout(existing);
          const timer = setTimeout(() => {
            setFlights((prev) => {
              const next = new Map(prev);
              next.delete(incoming.id);
              return next;
            });
            removalTimers.delete(incoming.id);
            lastStatus.delete(incoming.id);
          }, TERMINAL_REMOVAL_DELAY_MS);
          removalTimers.set(incoming.id, timer);
        }

        // Position-only updates arrive every tick; only status changes are log-worthy.
        if (lastStatus.get(incoming.id) !== incoming.status) {
          lastStatus.set(incoming.id, incoming.status);
          logIdRef.current += 1;
          const entry: LogEntry = {
            id: logIdRef.current,
            time: formatClock(new Date()),
            flightNumber: incoming.flightNumber,
            originCode: incoming.originCode,
            destinationCode: incoming.destinationCode,
            status: incoming.status,
          };
          setLog((prev) => [entry, ...prev].slice(0, LOG_CAP));
        }

        eventCountRef.current += 1;
      };

      socket.onerror = (event) => {
        console.error("skygate: websocket error", event);
      };

      socket.onclose = () => {
        if (!cancelled) reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
      };
    }

    connect();

    const rpsInterval = setInterval(() => {
      setEventsPerSecond(eventCountRef.current);
      eventCountRef.current = 0;
    }, RPS_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearTimeout(reconnectTimer);
      clearTimeout(graceTimer);
      clearInterval(rpsInterval);
      removalTimers.forEach(clearTimeout);
      removalTimers.clear();
      socket?.close();
    };
  }, []);

  return { flights, log, eventsPerSecond, connectedAt };
}
