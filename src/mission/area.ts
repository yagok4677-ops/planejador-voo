import { area as turfArea, buffer, kinks, polygon as turfPolygon } from '@turf/turf';
import { footprintM, lineSpacingM, photoSpacingM } from '../calc/photogrammetry';
import { t } from '../i18n/pt';
import { DEFAULT_PHOTO_INTERVAL_S, defaultAreaSpeedMs } from './photoInterval';
import type { BuildResult, FlightPoint, LngLat, MissionMode, MissionParams } from './types';

const R = 6371008.8;
const RAD = Math.PI / 180;

export function defaultParams(mode: MissionMode): MissionParams {
  const gimbalPitchDeg = mode === 'gradeDupla' ? -60 : mode === 'orbita' ? -30 : -90;
  const altitudeM = mode === 'orbita' ? 40 : 48;
  const frontOverlapPct = 83;
  const base: MissionParams = {
    altitudeM,
    frontOverlapPct,
    sideOverlapPct: 75,
    angleDeg: 0,
    gimbalPitchDeg,
    speedMs: mode === 'orbita' ? 3 : 5,
    marginM: 0,
  };
  if (mode !== 'area' && mode !== 'gradeDupla') return base;
  // fotos por intervalo no DJI Fly (2 s): velocidade que mantém a sobreposição
  return { ...base, speedMs: defaultAreaSpeedMs(altitudeM, frontOverlapPct), photoIntervalS: DEFAULT_PHOTO_INTERVAL_S };
}

type XY = [number, number];

/** Projeção equirretangular local (metros) em torno de (lon0, lat0). */
function makeFrame(lon0: number, lat0: number) {
  const k = Math.cos(lat0 * RAD);
  return {
    toXY: ([lon, lat]: LngLat): XY => [(lon - lon0) * RAD * k * R, (lat - lat0) * RAD * R],
    toLngLat: ([x, y]: XY): LngLat => [lon0 + x / (RAD * k * R), lat0 + y / (RAD * R)],
  };
}

/** Remove vértice de fechamento e duplicatas exatas; devolve anel aberto. */
function cleanRing(ring: LngLat[]): LngLat[] {
  const out: LngLat[] = [];
  for (const p of ring) if (!out.some((q) => q[0] === p[0] && q[1] === p[1])) out.push([p[0], p[1]]);
  return out;
}

function failure(error: string): BuildResult {
  return { ok: false, error };
}

/** Cruzamentos da reta u = c com o anel (em coordenadas u,v); devolve os v. */
function crossings(ring: XY[], c: number): number[] {
  const vs: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a[0] <= c !== b[0] <= c) {
      const f = (c - a[0]) / (b[0] - a[0]);
      vs.push(a[1] + f * (b[1] - a[1]));
    }
  }
  return vs;
}

function buildPass(
  ringLL: LngLat[],
  frame: ReturnType<typeof makeFrame>,
  angleDeg: number,
  spacingM: number,
  p: MissionParams,
): FlightPoint[] {
  const th = angleDeg * RAD;
  // direção da faixa (rumo bússola): d = (sin, cos); perpendicular n = (cos, -sin)
  const d: XY = [Math.sin(th), Math.cos(th)];
  const n: XY = [Math.cos(th), -Math.sin(th)];
  const uv: XY[] = ringLL.map((ll) => {
    const [x, y] = frame.toXY(ll);
    return [x * n[0] + y * n[1], x * d[0] + y * d[1]];
  });
  const uMin = Math.min(...uv.map((q) => q[0]));
  const uMax = Math.max(...uv.map((q) => q[0]));
  const count = Math.ceil((uMax - uMin) / spacingM - 1e-9);
  const points: FlightPoint[] = [];
  let forward = true;
  for (let i = 0; i < count; i++) {
    // polígono mais estreito que um espaçamento: uma única faixa no centro
    const c = count === 1 ? (uMin + uMax) / 2 : uMin + spacingM / 2 + i * spacingM;
    const vs = crossings(uv, c);
    if (vs.length < 2) continue;
    const vMin = Math.min(...vs);
    const vMax = Math.max(...vs);
    const ends: [number, number][] = forward ? [[c, vMin], [c, vMax]] : [[c, vMax], [c, vMin]];
    forward = !forward;
    for (const [u, v] of ends) {
      const x = u * n[0] + v * d[0];
      const y = u * n[1] + v * d[1];
      points.push({
        pos: frame.toLngLat([x, y]),
        altitudeM: p.altitudeM,
        headingDeg: null,
        gimbalPitchDeg: p.gimbalPitchDeg,
        actions: [],
      });
    }
  }
  return points;
}

function prepare(
  polygon: LngLat[],
  p: MissionParams,
): { ok: false; error: string } | { ok: true; ring: LngLat[]; frame: ReturnType<typeof makeFrame>; spacing: number; photoInterval: number } {
  let spacing: number;
  let photoInterval: number;
  let foot: { acrossM: number; alongM: number };
  try {
    spacing = lineSpacingM(p.altitudeM, p.sideOverlapPct);
    photoInterval = photoSpacingM(p.altitudeM, p.frontOverlapPct);
    foot = footprintM(p.altitudeM);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!Number.isFinite(p.marginM) || p.marginM < 0 || !Number.isFinite(p.angleDeg)) {
    return { ok: false, error: t.erroParametrosInvalidos };
  }
  if (!Array.isArray(polygon) || polygon.some((q) => !Array.isArray(q) || !Number.isFinite(q[0]) || !Number.isFinite(q[1]))) {
    return { ok: false, error: t.erroPoligonoPoucosPontos };
  }
  const ring = cleanRing(polygon);
  if (ring.length < 3) return { ok: false, error: t.erroPoligonoPoucosPontos };

  const feature = turfPolygon([[...ring, ring[0]]]);
  if (kinks(feature).features.length > 0) return { ok: false, error: t.erroPoligonoAutoIntersectado };
  if (turfArea(feature) < foot.acrossM * foot.alongM) return { ok: false, error: t.erroPoligonoPequeno };

  let working = ring;
  if (p.marginM > 0) {
    const buffered = buffer(feature, p.marginM, { units: 'meters' });
    const geom = buffered?.geometry;
    if (!geom || geom.type !== 'Polygon') return { ok: false, error: t.erroPoligonoPequeno };
    working = geom.coordinates[0].slice(0, -1).map((q) => [q[0], q[1]] as LngLat);
  }
  const lon0 = ring.reduce((s, q) => s + q[0], 0) / ring.length;
  const lat0 = ring.reduce((s, q) => s + q[1], 0) / ring.length;
  return { ok: true, ring: working, frame: makeFrame(lon0, lat0), spacing, photoInterval };
}

export function buildArea(polygon: LngLat[], p: MissionParams): BuildResult {
  const prep = prepare(polygon, p);
  if (!prep.ok) return failure(prep.error);
  const points = buildPass(prep.ring, prep.frame, p.angleDeg, prep.spacing, p);
  if (points.length === 0) return failure(t.erroPoligonoPequeno);
  return { ok: true, path: { points, photoIntervalM: prep.photoInterval } };
}

/** Área em angleDeg seguida de área em angleDeg + 90. */
export function buildGradeDupla(polygon: LngLat[], p: MissionParams): BuildResult {
  const prep = prepare(polygon, p);
  if (!prep.ok) return failure(prep.error);
  const first = buildPass(prep.ring, prep.frame, p.angleDeg, prep.spacing, p);
  const second = buildPass(prep.ring, prep.frame, p.angleDeg + 90, prep.spacing, p);
  if (first.length === 0 || second.length === 0) return failure(t.erroPoligonoPequeno);
  return { ok: true, path: { points: [...first, ...second], photoIntervalM: prep.photoInterval } };
}
