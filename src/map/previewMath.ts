import { distance } from '@turf/turf';
import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';
import { heightWarnings } from '../mission/safety';
import type { FlightPath, LngLat } from '../mission/types';

/** Lógica pura da prévia 3D (sem mapbox nem three). */

export interface WorldPoint {
  pos: LngLat;
  /** Metros acima do nível do mar = cota do terreno na decolagem + altura (relativa à decolagem). */
  absAltM: number;
  /** Parte (0-based). */
  part: number;
  /** Índice do ponto dentro da parte (0-based). */
  index: number;
}

export interface TrackPoint {
  pos: LngLat;
  absAltM: number;
}

/** Todos os pontos das partes, em ordem, com altitude absoluta. */
export function toWorldPoints(parts: FlightPath[], takeoffElevM: number): WorldPoint[] {
  const out: WorldPoint[] = [];
  parts.forEach((part, p) =>
    part.points.forEach((pt, index) => out.push({ pos: [pt.pos[0], pt.pos[1]], absAltM: takeoffElevM + pt.altitudeM, part: p, index })),
  );
  return out;
}

/** Distâncias acumuladas (m, 3D: horizontal pela turf + vertical). Guardadas por array (a prévia chama a cada quadro). */
const cumCache = new WeakMap<readonly TrackPoint[], number[]>();
function cumulative(points: readonly TrackPoint[]): number[] {
  const hit = cumCache.get(points);
  if (hit && hit.length === points.length) return hit;
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const h = distance(points[i - 1].pos, points[i].pos, { units: 'meters' });
    const v = points[i].absAltM - points[i - 1].absAltM;
    const d = Math.hypot(h, v);
    cum.push(cum[i - 1] + (Number.isFinite(d) ? d : 0));
  }
  cumCache.set(points, cum);
  return cum;
}

const validSpeed = (s: number): boolean => Number.isFinite(s) && s > 0;

/** Tempo (s) para percorrer a rota em linha reta entre pontos, na velocidade dada. Esperas não contam. */
export function pathDurationSec(points: readonly TrackPoint[], speedMs: number): number {
  if (points.length < 2 || !validSpeed(speedMs)) return 0;
  const cum = cumulative(points);
  return cum[cum.length - 1] / speedMs;
}

export interface DronePosition {
  pos: LngLat;
  absAltM: number;
  /** Trecho atual: entre points[segmentIndex] e points[segmentIndex + 1]. */
  segmentIndex: number;
  done: boolean;
}

/**
 * Posição do drone no tempo `tSec` (interpolação linear em lng/lat/alt pelos metros percorridos).
 * Depois do fim fica no último ponto com done = true. Rota vazia → null.
 */
export function dronePositionAt(points: readonly TrackPoint[], speedMs: number, tSec: number): DronePosition | null {
  const n = points.length;
  if (n === 0) return null;
  const last = points[n - 1];
  if (n === 1) return { pos: [last.pos[0], last.pos[1]], absAltM: last.absAltM, segmentIndex: 0, done: true };
  if (!validSpeed(speedMs)) return { pos: [points[0].pos[0], points[0].pos[1]], absAltM: points[0].absAltM, segmentIndex: 0, done: false };
  const cum = cumulative(points);
  const total = cum[n - 1];
  const d = Math.max(0, Number.isFinite(tSec) ? tSec : 0) * speedMs;
  if (d >= total) return { pos: [last.pos[0], last.pos[1]], absAltM: last.absAltM, segmentIndex: n - 2, done: true };
  // busca binária: último i com cum[i] <= d
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid - 1;
  }
  const a = points[lo];
  const b = points[lo + 1];
  const len = cum[lo + 1] - cum[lo];
  const f = len > 0 ? (d - cum[lo]) / len : 0;
  return {
    pos: [a.pos[0] + (b.pos[0] - a.pos[0]) * f, a.pos[1] + (b.pos[1] - a.pos[1]) * f],
    absAltM: a.absAltM + (b.absAltM - a.absAltM) * f,
    segmentIndex: lo,
    done: false,
  };
}

export type PreviewWarning =
  | { kind: 'acimaMax' | 'abaixoMin'; part: number; index: number; aglM: number; altitudeM: number }
  | { kind: 'semRelevo' };

const finite = (n: number | null): n is number => n !== null && Number.isFinite(n);

/**
 * Avisos de altura de todas as partes (heightWarnings em cada uma). Se a cota do terreno for
 * desconhecida na decolagem ou em algum ponto, o 1º item é { kind: 'semRelevo' } (não passa em silêncio);
 * os avisos acimaMax continuam valendo.
 */
export function previewWarnings(
  parts: FlightPath[],
  takeoff: LngLat,
  groundElevM: (p: LngLat) => number | null,
  cam: { maxAltitudeM: number; minAglM: number } = MINI5PRO,
): PreviewWarning[] {
  const out: PreviewWarning[] = [];
  let unknown = !finite(groundElevM(takeoff));
  parts.forEach((part, p) => {
    if (!unknown && part.points.some((pt) => !finite(groundElevM(pt.pos)))) unknown = true;
    for (const w of heightWarnings(part, takeoff, groundElevM, cam)) {
      out.push({ kind: w.kind, part: p, index: w.index, aglM: w.aglM, altitudeM: part.points[w.index].altitudeM });
    }
  });
  return unknown ? [{ kind: 'semRelevo' }, ...out] : out;
}

/** Texto pt do aviso ("Parte 2, ponto 12: só 8 m acima do terreno"). Parte/ponto contados a partir de 1. */
export function warningText(w: PreviewWarning, cam: { maxAltitudeM: number } = MINI5PRO): string {
  if (w.kind === 'semRelevo') return t.avisoSemRelevo;
  const parte = w.part + 1;
  const ponto = w.index + 1;
  if (w.kind === 'acimaMax') {
    return Number.isFinite(w.altitudeM) ? t.avisoPontoAlto(parte, ponto, Math.ceil(w.altitudeM), cam.maxAltitudeM) : t.avisoPontoAlturaInvalida(parte, ponto);
  }
  if (!Number.isFinite(w.aglM)) return t.avisoPontoAlturaInvalida(parte, ponto);
  // arredonda para o lado pior: nunca mostra "15 m" para quem está abaixo de 15 m
  return w.aglM < 0 ? t.avisoPontoAbaixoTerreno(parte, ponto, Math.ceil(-w.aglM)) : t.avisoPontoBaixo(parte, ponto, Math.floor(w.aglM));
}

/** Assinatura das cotas usadas pela prévia (0,1 m): muda quando o relevo carrega ou muda. */
export function terrainSignature(parts: FlightPath[], takeoff: LngLat, groundElevM: (p: LngLat) => number | null): string {
  const q = (p: LngLat): string => {
    const e = groundElevM(p);
    return finite(e) ? String(Math.round(e * 10)) : '?';
  };
  return [q(takeoff), ...parts.flatMap((part) => part.points.map((pt) => q(pt.pos)))].join(',');
}

export interface PlaybackClock {
  setDuration(sec: number): void;
  duration(): number;
  /** Tempo simulado (s), de 0 até duration. */
  timeSec(): number;
  play(): void;
  pause(): void;
  /** Volta a 0 e pausa (a velocidade escolhida fica). */
  reset(): void;
  setSpeed(factor: number): void;
  speed(): number;
  isPlaying(): boolean;
  isDone(): boolean;
}

/** Relógio da prévia: tempo real × velocidade escolhida; para sozinho no fim. */
export function createPlaybackClock(now: () => number = () => performance.now()): PlaybackClock {
  let base = 0;
  let startedAt: number | null = null;
  let factor = 1;
  let dur = 0;
  const raw = (): number => base + (startedAt === null ? 0 : ((now() - startedAt) / 1000) * factor);
  const timeSec = (): number => Math.min(dur, raw());
  const settle = (): void => {
    // chegou ao fim: congela em duration
    if (startedAt !== null && raw() >= dur) {
      base = dur;
      startedAt = null;
    }
  };
  return {
    setDuration(sec) {
      dur = Number.isFinite(sec) && sec > 0 ? sec : 0;
      base = Math.min(base, dur);
    },
    duration: () => dur,
    timeSec,
    play() {
      settle();
      if (startedAt !== null) return;
      if (base >= dur) base = 0;
      startedAt = now();
    },
    pause() {
      base = timeSec();
      startedAt = null;
    },
    reset() {
      base = 0;
      startedAt = null;
    },
    setSpeed(f) {
      if (startedAt !== null) {
        base = timeSec();
        startedAt = now();
      }
      factor = f;
    },
    speed: () => factor,
    isPlaying() {
      settle();
      return startedAt !== null;
    },
    isDone: () => dur > 0 ? timeSec() >= dur : true,
  };
}
