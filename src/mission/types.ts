export type LngLat = [number, number];
export type MissionMode = 'area' | 'gradeDupla' | 'orbita' | 'waypoints';
export type ActionType = 'foto' | 'girar' | 'inclinarCamera' | 'esperar' | 'iniciarGravacao' | 'pararGravacao';

/** girar: graus; inclinarCamera: graus; esperar: segundos */
export interface WaypointAction {
  type: ActionType;
  value?: number;
}

export interface MissionParams {
  altitudeM: number;
  frontOverlapPct: number;
  sideOverlapPct: number;
  angleDeg: number;
  gimbalPitchDeg: number;
  speedMs: number;
  marginM: number;
  /** Área/Grade dupla: intervalo (s) da foto por intervalo ligada no DJI Fly (2, 3 ou 5). Ausente = 2 s. */
  photoIntervalS?: number;
}

export interface Mission {
  id: string;
  name: string;
  mode: MissionMode;
  updatedAt: number;
  takeoff: LngLat | null;
  /** true = decolagem posta pelo app (segue o 1º ponto da geometria); false = marcada pelo usuário (arrastada/GPS). */
  takeoffAuto?: boolean;
  polygon: LngLat[] | null; // area / gradeDupla
  orbit: { center: LngLat; radiusM: number; points: number; extraRingAltitudesM: number[] } | null; // anéis extras em outras alturas
  waypoints: { pos: LngLat; altitudeM: number; actions: WaypointAction[] }[]; // waypoints
  params: MissionParams;
}

export interface FlightPoint {
  pos: LngLat;
  altitudeM: number;
  headingDeg: number | null;
  gimbalPitchDeg: number;
  actions: WaypointAction[];
}

export interface FlightPath {
  points: FlightPoint[];
  photoIntervalM: number | null; // null = só fotos por ação
}

export type BuildResult = { ok: true; path: FlightPath } | { ok: false; error: string }; // error = texto pt
