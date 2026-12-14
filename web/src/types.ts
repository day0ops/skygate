export interface Meta {
  version: string;
  color: string;
  buildVersion: string;
}

export interface Gate {
  code: string;
}

export interface Airport {
  code: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
  gates: Gate[];
}

export type FlightStatus =
  | "scheduled"
  | "boarding"
  | "departed"
  | "airborne"
  | "holding"
  | "landed"
  | "delayed"
  | "cancelled";

export interface Position {
  lat: number;
  lon: number;
  /** Degrees true, 0 = north, clockwise. */
  heading: number;
  progress: number;
}

export interface Flight {
  id: string;
  flightNumber: string;
  originCode: string;
  destinationCode: string;
  aircraftId: string;
  status: FlightStatus;
  scheduledDeparture: string;
  scheduledArrival: string;
  gate?: string;
  position?: Position;
  delayMinutes?: number;
}

export interface FlightUpdateMessage {
  type: "flight_update";
  flight: Flight;
}

export interface LogEntry {
  id: number;
  /** Local time, HH:MM:SS. */
  time: string;
  flightNumber: string;
  originCode: string;
  destinationCode: string;
  status: FlightStatus;
}
