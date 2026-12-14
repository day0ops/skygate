import { useMemo } from "react";
import { useAirports } from "./hooks/useAirports";
import { useMeta } from "./hooks/useMeta";
import { useFlightSocket } from "./hooks/useFlightSocket";
import { useTheme } from "./hooks/useTheme";
import { useViewportSize } from "./hooks/useViewportSize";
import { createProjection } from "./geo/projection";
import { Header } from "./components/Header";
import { StatsBar } from "./components/StatsBar";
import { ColorLegend } from "./components/ColorLegend";
import { WorldMap } from "./components/WorldMap";
import { FlightRoutes } from "./components/FlightRoutes";
import { FlightEffects } from "./components/FlightEffects";
import { FlightLayer } from "./components/FlightLayer";
import { ActivityLog } from "./components/ActivityLog";
import { Footer } from "./components/Footer";

/** Composes the full-bleed world map with live flights and the floating glass panels around it. */
export function App() {
  const meta = useMeta();
  const airports = useAirports();
  const { flights, log, eventsPerSecond, connectedAt } = useFlightSocket();
  const { theme, toggle } = useTheme();
  const { width, height } = useViewportSize();
  const projection = useMemo(() => createProjection(width, height), [width, height]);
  // Landed and cancelled flights linger on the map for a few seconds before removal.
  const active = useMemo(
    () => [...flights.values()].filter((f) => f.status !== "landed" && f.status !== "cancelled").length,
    [flights],
  );
  const holding = useMemo(() => [...flights.values()].filter((f) => f.status === "holding").length, [flights]);

  return (
    <>
      <Header meta={meta} />
      <main>
        <WorldMap
          projection={projection}
          airports={airports}
          overlay={<FlightLayer projection={projection} flights={flights} airports={airports} />}
        >
          <FlightRoutes projection={projection} flights={flights} airports={airports} />
          <FlightEffects projection={projection} flights={flights} airports={airports} connectedAt={connectedAt} />
        </WorldMap>
        <StatsBar
          activeFlights={active}
          eventsPerSecond={eventsPerSecond}
          holding={holding}
          theme={theme}
          onToggleTheme={toggle}
        />
        <ColorLegend />
      </main>
      <ActivityLog entries={log} connectedAt={connectedAt} />
      <Footer meta={meta} />
    </>
  );
}
