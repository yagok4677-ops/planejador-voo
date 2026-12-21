import { bearing, destination } from '@turf/turf';
import { t } from '../i18n/pt';
import type { BuildResult, FlightPoint, LngLat, Mission, MissionParams } from './types';

const MIN_RADIUS_M = 5;
const MIN_POINTS = 3;

function failure(error: string): BuildResult {
  return { ok: false, error };
}

const validAltitude = (a: unknown): a is number => typeof a === 'number' && Number.isFinite(a) && a > 0;

/**
 * Órbita: um anel em p.altitudeM e um por item de extraRingAltitudesM (em ordem).
 * Cada anel começa ao norte do centro e segue no sentido horário; o drone mira o centro.
 */
export function buildOrbit(o: NonNullable<Mission['orbit']>, p: MissionParams): BuildResult {
  if (!o || !Array.isArray(o.center) || !Number.isFinite(o.center[0]) || !Number.isFinite(o.center[1])) {
    return failure(t.erroPosicaoInvalida);
  }
  if (!Number.isFinite(o.radiusM) || o.radiusM < MIN_RADIUS_M) return failure(t.erroRaioOrbita);
  if (!Number.isInteger(o.points) || o.points < MIN_POINTS) return failure(t.erroPontosOrbita);
  const extras = Array.isArray(o.extraRingAltitudesM) ? o.extraRingAltitudesM : [];
  const altitudes = [p.altitudeM, ...extras];
  if (!altitudes.every(validAltitude)) return failure(t.erroAltitudePonto);

  const step = 360 / o.points;
  const ring: { pos: LngLat; heading: number }[] = [];
  for (let i = 0; i < o.points; i++) {
    const d = destination(o.center, o.radiusM, i * step, { units: 'meters' }).geometry.coordinates;
    const pos: LngLat = [d[0], d[1]];
    const heading = (bearing(pos, o.center) + 360) % 360;
    ring.push({ pos, heading: heading >= 360 ? 0 : heading });
  }

  const points: FlightPoint[] = [];
  for (const altitudeM of altitudes) {
    for (const r of ring) {
      points.push({
        pos: [r.pos[0], r.pos[1]],
        altitudeM,
        headingDeg: r.heading,
        gimbalPitchDeg: p.gimbalPitchDeg,
        actions: [{ type: 'foto' }],
      });
    }
  }
  return { ok: true, path: { points, photoIntervalM: null } };
}
