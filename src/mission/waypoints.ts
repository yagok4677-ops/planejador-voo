import { t } from '../i18n/pt';
import type { BuildResult, FlightPoint, Mission, MissionParams, WaypointAction } from './types';

const MAX_WAIT_S = 300;
const NO_VALUE = new Set(['foto', 'iniciarGravacao', 'pararGravacao']);

function failure(error: string): BuildResult {
  return { ok: false, error };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function actionValid(a: WaypointAction): boolean {
  if (!a || typeof a !== 'object') return false;
  switch (a.type) {
    case 'girar':
      return finite(a.value);
    case 'inclinarCamera':
      return finite(a.value) && a.value >= -90 && a.value <= 0;
    case 'esperar':
      return finite(a.value) && a.value > 0 && a.value <= MAX_WAIT_S;
    default:
      return NO_VALUE.has(a.type) && a.value === undefined;
  }
}

const norm360 = (deg: number): number => {
  const r = ((deg % 360) + 360) % 360;
  return r >= 360 ? 0 : r;
};

/** Waypoints livre: copia altura e ações; heading só vem de `girar`, gimbal de `inclinarCamera`. */
export function buildWaypoints(wps: Mission['waypoints'], p: MissionParams): BuildResult {
  if (!Array.isArray(wps) || wps.length < 2) return failure(t.erroSemPontos);

  const points: FlightPoint[] = [];
  for (let i = 0; i < wps.length; i++) {
    const w = wps[i];
    if (!w || !Array.isArray(w.pos) || !finite(w.pos[0]) || !finite(w.pos[1])) return failure(t.erroPosicaoInvalida);
    if (!finite(w.altitudeM) || w.altitudeM <= 0) return failure(t.erroAltitudePonto);
    const actions = Array.isArray(w.actions) ? w.actions : [];
    if (!actions.every(actionValid)) return failure(t.erroAcaoInvalidaNoPonto(i + 1));

    let headingDeg: number | null = null;
    let gimbalPitchDeg = p.gimbalPitchDeg;
    for (const a of actions) {
      if (a.type === 'girar') headingDeg = norm360(a.value as number);
      else if (a.type === 'inclinarCamera') gimbalPitchDeg = a.value as number;
    }
    points.push({
      pos: [w.pos[0], w.pos[1]],
      altitudeM: w.altitudeM,
      headingDeg,
      gimbalPitchDeg,
      actions: actions.map((a): WaypointAction => (a.value === undefined ? { type: a.type } : { type: a.type, value: a.value })),
    });
  }
  return { ok: true, path: { points, photoIntervalM: null } };
}
