import { defaultParams } from '../mission/area';
import { t } from '../i18n/pt';
import { fmtDateTime } from './format';
import type { LngLat, Mission, MissionMode } from '../mission/types';

export interface MissionStore {
  get(): Mission;
  /** Atualização imutável: `fn` devolve uma nova missão (ou a mesma, para não mudar nada). Marca updatedAt. */
  update(fn: (m: Mission) => Mission): void;
  /** Troca a missão inteira (abrir, nova, importar). Aplica a decolagem automática (syncAutoTakeoff). */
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

/** A missão inicial também passa por syncAutoTakeoff (missão aberta ao iniciar o app). */
export function createMissionStore(initial: Mission): MissionStore {
  let current = syncAutoTakeoff(initial);
  const listeners = new Set<(m: Mission) => void>();
  const emit = (): void => {
    for (const cb of [...listeners]) cb(current);
  };
  return {
    get: () => current,
    update(fn) {
      const next = fn(current);
      if (next === current) return;
      current = syncAutoTakeoff({ ...next, updatedAt: Math.max(Date.now(), current.updatedAt + 1) });
      emit();
    },
    replace(m) {
      // missão aberta/importada: decolagem automática desatualizada é corrigida já (updatedAt fica como veio)
      current = syncAutoTakeoff(m);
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
  return m.takeoff ?? geometryAnchor(m);
}

/** 1º vértice / centro / 1º ponto da geometria do modo atual, ou null. */
export function geometryAnchor(m: Mission): LngLat | null {
  if ((m.mode === 'area' || m.mode === 'gradeDupla') && m.polygon && m.polygon.length > 0) return m.polygon[0];
  if (m.mode === 'orbita' && m.orbit) return m.orbit.center;
  if (m.mode === 'waypoints' && m.waypoints.length > 0) return m.waypoints[0].pos;
  return null;
}

const sameLngLat = (a: LngLat | null, b: LngLat | null): boolean => (a === null || b === null ? a === b : a[0] === b[0] && a[1] === b[1]);

/**
 * Decolagem automática segue a geometria do modo atual (redesenho, troca de modo, ponto arrastado).
 * Decolagem do usuário (takeoffAuto === false) nunca é movida. Missão antiga com decolagem e sem
 * takeoffAuto é tratada como do usuário (não move o que alguém pode ter marcado de propósito).
 * Sem decolagem (null) é sempre automática, mesmo com takeoffAuto false (ex.: arquivo importado),
 * para a missão nunca ficar sem decolagem.
 */
export function syncAutoTakeoff(m: Mission): Mission {
  const auto = m.takeoff === null || m.takeoffAuto === true;
  if (!auto) return m;
  const a = geometryAnchor(m);
  const takeoff: LngLat | null = a ? [a[0], a[1]] : null;
  if (m.takeoffAuto === true && sameLngLat(m.takeoff, takeoff)) return m;
  return { ...m, takeoff, takeoffAuto: true };
}
