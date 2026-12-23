import { distance } from '@turf/turf';
import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';
import { segmentSeconds, transitSpeedMs } from '../mission/legs';
import { aboveMaxOverGround, heightWarnings } from '../mission/safety';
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
  /** Segundos parado no ponto (ações `esperar`). */
  waitSec?: number;
}

/** Todos os pontos das partes, em ordem, com altitude absoluta. */
export function toWorldPoints(parts: FlightPath[], takeoffElevM: number): WorldPoint[] {
  const out: WorldPoint[] = [];
  parts.forEach((part, p) =>
    part.points.forEach((pt, index) => out.push({ pos: [pt.pos[0], pt.pos[1]], absAltM: takeoffElevM + pt.altitudeM, part: p, index })),
  );
  return out;
}

export type Leg = 'ida' | 'rota' | 'volta';
export interface FullTrackPoint extends TrackPoint {
  part: number;
  leg: Leg;
  /** Índice do ponto na parte (0-based); null nos pontos da decolagem. */
  index: number | null;
  waitSec: number;
}

const waitOf = (actions: { type: string; value?: number }[]): number =>
  actions.reduce((s, a) => s + (a.type === 'esperar' && Number.isFinite(a.value) ? (a.value as number) : 0), 0);

/**
 * Trajeto completo de uma parte. Com decolagem (modelo): no chão da decolagem → sobe na vertical até a
 * altura do 1º ponto → reto nessa altura até o 1º ponto → rota → do último ponto reto, na altura dele,
 * até cima da decolagem → desce na vertical.
 */
export function withLegs(part: FlightPath, takeoff: LngLat | null, takeoffElevM: number, partIndex = 0): FullTrackPoint[] {
  const pts = part.points;
  const route: FullTrackPoint[] = pts.map((pt, index) => ({
    pos: [pt.pos[0], pt.pos[1]],
    absAltM: takeoffElevM + pt.altitudeM,
    part: partIndex,
    leg: 'rota',
    index,
    waitSec: waitOf(pt.actions),
  }));
  if (!takeoff || pts.length === 0) return route;
  const tk = (leg: Leg, altM: number): FullTrackPoint => ({ pos: [takeoff[0], takeoff[1]], absAltM: takeoffElevM + altM, part: partIndex, leg, index: null, waitSec: 0 });
  return [tk('ida', 0), tk('ida', pts[0].altitudeM), ...route, tk('volta', pts[pts.length - 1].altitudeM), tk('volta', 0)];
}

/** Todas as partes, cada uma com sua ida e volta (troca de bateria na decolagem entre as partes). */
export function fullTrack(parts: FlightPath[], takeoff: LngLat | null, takeoffElevM: number): FullTrackPoint[] {
  return parts.flatMap((part, i) => withLegs(part, takeoff, takeoffElevM, i));
}

/** Trecho i (de points[i] a points[i+1]) é da ida, da rota ou da volta. */
export function segmentLeg(points: readonly FullTrackPoint[], i: number): Leg {
  if (points[i].leg === 'ida') return 'ida';
  if (points[i + 1].leg === 'volta') return 'volta';
  return 'rota';
}

interface Timeline {
  speedMs: number;
  climbMs: number;
  /** Segundos de deslocamento (sem esperas) acumulados até a chegada no ponto i. */
  move: number[];
  /** Segundos de espera antes de chegar no ponto i (soma das esperas dos pontos anteriores). */
  waitBefore: number[];
  totalWait: number;
}
/**
 * Guardado por array (a prévia chama a cada quadro). Tempo de cada trecho pelo modelo único de
 * legs.ts: max(horizontal ÷ velocidade, |Δaltura| ÷ climbMs) — o mesmo de Números e da divisão.
 */
const cache = new WeakMap<readonly TrackPoint[], Timeline>();
function timeline(points: readonly TrackPoint[], speedMs: number, climbMs: number): Timeline {
  const hit = cache.get(points);
  if (hit && hit.move.length === points.length && hit.speedMs === speedMs && hit.climbMs === climbMs) return hit;
  const move = [0];
  const waitBefore = [0];
  const w = (i: number): number => {
    const v = points[i].waitSec ?? 0;
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  for (let i = 1; i < points.length; i++) {
    const h = distance(points[i - 1].pos, points[i].pos, { units: 'meters' });
    // ida até o 1º ponto (trecho que sai do topo da subida na decolagem) na velocidade de trânsito do KMZ (legs.ts)
    const prev = points[i - 1] as Partial<FullTrackPoint>;
    const speed = prev.leg === 'ida' && (points[i] as Partial<FullTrackPoint>).leg !== 'ida' ? transitSpeedMs(speedMs) : speedMs;
    const sec = segmentSeconds(h, points[i].absAltM - points[i - 1].absAltM, speed, climbMs);
    move.push(move[i - 1] + (Number.isFinite(sec) ? sec : 0));
    waitBefore.push(waitBefore[i - 1] + w(i - 1));
  }
  const n = points.length;
  const tl = { speedMs, climbMs, move, waitBefore, totalWait: n ? waitBefore[n - 1] + w(n - 1) : 0 };
  cache.set(points, tl);
  return tl;
}

const validSpeed = (s: number): boolean => Number.isFinite(s) && s > 0;

/** Tempo (s) do trajeto: trechos pelo modelo de legs.ts (velocidade horizontal e de subida) + esperas. */
export function pathDurationSec(points: readonly TrackPoint[], speedMs: number, climbMs: number = MINI5PRO.climbMs): number {
  if (points.length < 2 || !validSpeed(speedMs) || !validSpeed(climbMs)) return 0;
  const tl = timeline(points, speedMs, climbMs);
  return tl.move[tl.move.length - 1] + tl.totalWait;
}

export interface DronePosition {
  pos: LngLat;
  absAltM: number;
  /** Trecho atual: entre points[segmentIndex] e points[segmentIndex + 1]. */
  segmentIndex: number;
  done: boolean;
}

/**
 * Posição do drone no tempo `tSec`: interpolação linear em lng/lat/alt pelo tempo do trecho,
 * parado nos pontos durante as esperas. Depois do fim fica no último ponto com done = true. Vazio → null.
 */
export function dronePositionAt(
  points: readonly TrackPoint[],
  speedMs: number,
  tSec: number,
  climbMs: number = MINI5PRO.climbMs,
): DronePosition | null {
  const n = points.length;
  if (n === 0) return null;
  const last = points[n - 1];
  const at = (p: TrackPoint, segmentIndex: number, done: boolean): DronePosition => ({ pos: [p.pos[0], p.pos[1]], absAltM: p.absAltM, segmentIndex, done });
  if (n === 1) return at(last, 0, true);
  if (!validSpeed(speedMs) || !validSpeed(climbMs)) return at(points[0], 0, false);
  const tl = timeline(points, speedMs, climbMs);
  const total = tl.move[n - 1] + tl.totalWait;
  const t = Math.max(0, Number.isFinite(tSec) ? tSec : 0);
  if (t >= total) return at(last, n - 2, true);
  const arrive = (i: number): number => tl.move[i] + tl.waitBefore[i];
  // último i com chegada <= t
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arrive(mid) <= t) lo = mid;
    else hi = mid - 1;
  }
  const seg = Math.min(lo, n - 2);
  const depart = arrive(lo) + (tl.waitBefore[lo + 1] ?? tl.totalWait) - tl.waitBefore[lo];
  if (t <= depart || lo === n - 1) return at(points[lo], seg, false); // parado (esperando) no ponto
  const a = points[lo];
  const b = points[lo + 1];
  const dur = tl.move[lo + 1] - tl.move[lo];
  const f = dur > 0 ? Math.min(1, (t - depart) / dur) : 0;
  return {
    pos: [a.pos[0] + (b.pos[0] - a.pos[0]) * f, a.pos[1] + (b.pos[1] - a.pos[1]) * f],
    absAltM: a.absAltM + (b.absAltM - a.absAltM) * f,
    segmentIndex: lo,
    done: false,
  };
}

/** Aviso num ponto da rota (heightWarnings). */
export interface VertexWarning {
  kind: 'acimaMax' | 'acimaMaxSolo' | 'abaixoMin';
  part: number;
  index: number;
  aglM: number;
  altitudeM: number;
}
/**
 * Aviso entre pontos: `abaixoMin` = amostra mais baixa de um trecho seguido abaixo do mínimo;
 * `acimaMaxSolo` = amostra mais ALTA sobre o terreno de um trecho seguido acima do limite.
 */
export interface SegmentWarning {
  kind: 'abaixoMin' | 'acimaMaxSolo';
  part: number;
  /** Índice do trecho no trajeto passado (de track[i] a track[i+1]). */
  segmentIndex: number;
  leg: Leg;
  /** Índices dos pontos da rota nas pontas do trecho (null = decolagem). */
  from: number | null;
  to: number | null;
  /** Metros (na horizontal) desde o início do trecho até a amostra pior (mais baixa / mais alta). */
  distanceAlongM: number;
  pos: LngLat;
  absAltM: number;
  aglM: number;
}
export type PreviewWarning = VertexWarning | SegmentWarning | { kind: 'semRelevo' };

const finite = (n: number | null): n is number => n !== null && Number.isFinite(n);

/**
 * Folga sobre o terreno a cada `stepM` metros ao longo de todos os trechos do trajeto (ida e volta
 * incluídas; a subida/descida vertical na própria decolagem não). Amostras seguidas abaixo de minAglM
 * no mesmo trecho viram um aviso só (o AGL mais baixo); amostras seguidas acima de maxAltitudeM sobre o
 * terreno viram um `acimaMaxSolo` só (o AGL mais alto; sem repetir o que o aviso acima da decolagem já cobre,
 * ver aboveMaxOverGround). Cota desconhecida/NaN (decolagem ou amostra)
 * → { kind: 'semRelevo' } no início (falha fechada).
 * Deve ser usada também pela exportação (Tarefa 12) para bloquear o download.
 * Pontas: amostra interna de cada trecho; a ponta da decolagem entra (os pontos da rota já são checados por heightWarnings).
 */
export function sampledClearanceWarnings(
  track: readonly FullTrackPoint[],
  takeoffElevM: number | null,
  groundElevM: (p: LngLat) => number | null,
  stepM = 10,
  cam: { minAglM: number; maxAltitudeM: number } = MINI5PRO,
): (SegmentWarning | { kind: 'semRelevo' })[] {
  if (!finite(takeoffElevM)) return [{ kind: 'semRelevo' }];
  const step = Number.isFinite(stepM) && stepM > 0 ? stepM : 10;
  const out: SegmentWarning[] = [];
  let unknown = false;
  for (let i = 0; i + 1 < track.length; i++) {
    const a = track[i];
    const b = track[i + 1];
    const L = distance(a.pos, b.pos, { units: 'meters' });
    if (!(L > 1e-6)) continue; // vertical (decolagem) ou ponto repetido
    const leg = segmentLeg(track, i);
    const ds: number[] = [];
    if (leg === 'ida') ds.push(0);
    for (let d = step; d < L - 1e-6; d += step) ds.push(d);
    if (leg === 'volta') ds.push(L);
    let low: SegmentWarning | null = null; // trecho seguido abaixo do mínimo
    let high: SegmentWarning | null = null; // trecho seguido acima do limite sobre o terreno
    for (const d of ds) {
      const f = d / L;
      const pos: LngLat = [a.pos[0] + (b.pos[0] - a.pos[0]) * f, a.pos[1] + (b.pos[1] - a.pos[1]) * f];
      const absAltM = a.absAltM + (b.absAltM - a.absAltM) * f;
      const g = groundElevM(pos);
      if (!finite(g)) {
        unknown = true;
        low = high = null;
        continue;
      }
      const agl = absAltM - g;
      const sample = { distanceAlongM: d, pos, absAltM, aglM: agl };
      if (!(agl >= cam.minAglM)) {
        high = null;
        if (low === null) {
          low = { kind: 'abaixoMin', part: a.part, segmentIndex: i, leg, from: a.index, to: b.index, ...sample };
          out.push(low);
        } else if (agl < low.aglM) Object.assign(low, sample);
      } else if (aboveMaxOverGround(agl, absAltM - takeoffElevM, cam.maxAltitudeM)) {
        low = null;
        if (high === null) {
          high = { kind: 'acimaMaxSolo', part: a.part, segmentIndex: i, leg, from: a.index, to: b.index, ...sample };
          out.push(high);
        } else if (agl > high.aglM) Object.assign(high, sample);
      } else {
        low = high = null;
      }
    }
  }
  return unknown ? [{ kind: 'semRelevo' }, ...out] : out;
}

/**
 * Avisos de altura de todas as partes: pontos (heightWarnings) + trechos amostrados a cada 10 m
 * (sampledClearanceWarnings, com ida e volta). Cota desconhecida na decolagem, num ponto ou numa
 * amostra → o 1º item é { kind: 'semRelevo' } (não passa em silêncio); acimaMax continua valendo.
 */
export function previewWarnings(
  parts: FlightPath[],
  takeoff: LngLat,
  groundElevM: (p: LngLat) => number | null,
  cam: { maxAltitudeM: number; minAglM: number } = MINI5PRO,
): PreviewWarning[] {
  const takeoffElev = groundElevM(takeoff);
  let unknown = !finite(takeoffElev);
  const perPart: PreviewWarning[][] = parts.map(() => []);
  parts.forEach((part, p) => {
    if (!unknown && part.points.some((pt) => !finite(groundElevM(pt.pos)))) unknown = true;
    for (const w of heightWarnings(part, takeoff, groundElevM, cam)) {
      perPart[p].push({ kind: w.kind, part: p, index: w.index, aglM: w.aglM, altitudeM: part.points[w.index].altitudeM });
    }
  });
  if (finite(takeoffElev)) {
    for (const w of sampledClearanceWarnings(fullTrack(parts, takeoff, takeoffElev), takeoffElev, groundElevM, 10, cam)) {
      if (w.kind === 'semRelevo') unknown = true;
      else perPart[w.part].push(w);
    }
  }
  const out = perPart.flat();
  return unknown ? [{ kind: 'semRelevo' }, ...out] : out;
}

function placeText(w: VertexWarning | SegmentWarning): string {
  const parte = w.part + 1;
  if ('index' in w) return t.localPonto(parte, w.index + 1);
  if (w.leg === 'ida') return t.localIda(parte);
  if (w.leg === 'volta') return t.localVolta(parte);
  return t.localTrecho(parte, (w.from ?? 0) + 1, (w.to ?? 0) + 1);
}

/** Texto pt do aviso ("Parte 2, ponto 12: só 8 m acima do terreno"). Parte/ponto contados a partir de 1. */
export function warningText(w: PreviewWarning, cam: { maxAltitudeM: number } = MINI5PRO): string {
  if (w.kind === 'semRelevo') return t.avisoSemRelevo;
  const place = placeText(w);
  if (w.kind === 'acimaMax') {
    const alt = (w as VertexWarning).altitudeM;
    return `${place}: ${Number.isFinite(alt) ? t.sufixoAcimaMax(Math.ceil(alt), cam.maxAltitudeM) : t.sufixoAlturaInvalida}`;
  }
  if (!Number.isFinite(w.aglM)) return `${place}: ${t.sufixoAlturaInvalida}`;
  // arredonda para o lado pior: nunca mostra "120 m" para quem está acima de 120 m
  if (w.kind === 'acimaMaxSolo') return `${place}: ${t.sufixoAcimaMaxSolo(Math.ceil(w.aglM), cam.maxAltitudeM)}`;
  // arredonda para o lado pior: nunca mostra "15 m" para quem está abaixo de 15 m
  return `${place}: ${w.aglM < 0 ? t.sufixoAbaixoTerreno(Math.ceil(-w.aglM)) : t.sufixoSoAcima(Math.floor(w.aglM))}`;
}

/** Assinatura das cotas usadas pela prévia (0,1 m) e dos avisos: muda quando o relevo carrega ou muda. */
export function terrainSignature(parts: FlightPath[], takeoff: LngLat, groundElevM: (p: LngLat) => number | null): string {
  const q = (p: LngLat): string => {
    const e = groundElevM(p);
    return finite(e) ? String(Math.round(e * 10)) : '?';
  };
  const vertices = [q(takeoff), ...parts.flatMap((part) => part.points.map((pt) => q(pt.pos)))].join(',');
  // os avisos entram também: o relevo pode carregar só entre os pontos (amostras de 10 m)
  return `${vertices}|${previewWarnings(parts, takeoff, groundElevM).map((w) => warningText(w)).join('|')}`;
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
