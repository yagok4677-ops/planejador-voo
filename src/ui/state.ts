import { defaultParams } from '../mission/area';
import { t } from '../i18n/pt';
import { fmtDateTime } from './format';
import type { LngLat, Mission, MissionMode } from '../mission/types';

export interface MissionStore {
  get(): Mission;
  /** Atualização imutável: `fn` devolve uma nova missão (ou a mesma, para não mudar nada). Marca updatedAt. */
  update(fn: (m: Mission) => Mission): void;
  /** Troca a missão inteira (abrir, nova, importar). */
  replace(m: Mission): void;
  onMissionChange(cb: (m: Mission) => void): () => void;
}

/** Padrões da órbita quando o centro é marcado pela primeira vez. */
export const ORBIT_DEFAULTS = { radiusM: 30, points: 24 } as const;

export function newMission(mode: MissionMode = 'area', now: Date = new Date()): Mission {
  return {
    id: crypto.randomUUID(),
    name: t.nomeMissao(fmtDateTime(now)),
    mode,
    updatedAt: now.getTime(),
    takeoff: null,
    polygon: null,
    orbit: null,
    waypoints: [],
    params: defaultParams(mode),
  };
}

export function createMissionStore(initial: Mission): MissionStore {
  let current = initial;
  const listeners = new Set<(m: Mission) => void>();
  const emit = (): void => {
    for (const cb of [...listeners]) cb(current);
  };
  return {
    get: () => current,
    update(fn) {
      const next = fn(current);
      if (next === current) return;
      current = { ...next, updatedAt: Math.max(Date.now(), current.updatedAt + 1) };
      emit();
    },
    replace(m) {
      current = m;
      emit();
    },
    onMissionChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

/** Ponto de referência da missão (para centralizar o mapa): decolagem, senão a geometria do modo atual. */
export function missionAnchor(m: Mission): LngLat | null {
  if (m.takeoff) return m.takeoff;
  if ((m.mode === 'area' || m.mode === 'gradeDupla') && m.polygon && m.polygon.length > 0) return m.polygon[0];
  if (m.mode === 'orbita' && m.orbit) return m.orbit.center;
  if (m.mode === 'waypoints' && m.waypoints.length > 0) return m.waypoints[0].pos;
  return null;
}
