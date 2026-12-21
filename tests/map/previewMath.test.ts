import { describe, expect, test } from 'vitest';
import {
  createPlaybackClock,
  dronePositionAt,
  pathDurationSec,
  previewWarnings,
  terrainSignature,
  toWorldPoints,
  warningText,
} from '../../src/map/previewMath';
import { t } from '../../src/i18n/pt';
import type { FlightPath, FlightPoint, LngLat } from '../../src/mission/types';

const t0: LngLat = [-44.2, -2.55];
const M_PER_DEG_LON = 111319.49 * Math.cos((t0[1] * Math.PI) / 180);
const pt = (eastM: number, altitudeM = 48): FlightPoint => ({
  pos: [t0[0] + eastM / M_PER_DEG_LON, t0[1]], altitudeM, headingDeg: null, gimbalPitchDeg: -90, actions: [],
});
const path = (...pts: FlightPoint[]): FlightPath => ({ points: pts, photoIntervalM: 10 });

describe('toWorldPoints', () => {
  test('altitude absoluta = cota da decolagem + altura; partes numeradas em ordem', () => {
    const w = toWorldPoints([path(pt(0, 48), pt(100, 50)), path(pt(100, 50), pt(200, 60))], 30);
    expect(w.map((x) => x.absAltM)).toEqual([78, 80, 80, 90]);
    expect(w.map((x) => x.part)).toEqual([0, 0, 1, 1]);
    expect(w.map((x) => x.index)).toEqual([0, 1, 0, 1]);
    expect(w[1].pos).toEqual(pt(100).pos);
  });
  test('sem partes → []', () => {
    expect(toWorldPoints([], 10)).toEqual([]);
  });
});

describe('dronePositionAt / pathDurationSec', () => {
  // 100 m a leste, depois sobe 0 e vai mais 100 m a leste
  const pts = [
    { pos: pt(0).pos, absAltM: 50 },
    { pos: pt(100).pos, absAltM: 50 },
    { pos: pt(200).pos, absAltM: 70 },
  ];
  const seg2 = Math.hypot(100, 20);
  test('duração = comprimento 3D ÷ velocidade', () => {
    expect(pathDurationSec(pts, 5)).toBeCloseTo((100 + seg2) / 5, 1);
  });
  test('interpola no meio do 1º trecho', () => {
    const d = dronePositionAt(pts, 5, 10)!; // 50 m
    expect(d.segmentIndex).toBe(0);
    expect(d.done).toBe(false);
    expect((d.pos[0] - t0[0]) * M_PER_DEG_LON).toBeCloseTo(50, 0);
    expect(d.pos[1]).toBeCloseTo(t0[1], 9);
    expect(d.absAltM).toBeCloseTo(50, 6);
  });
  test('interpola altura no meio do 2º trecho (subida)', () => {
    const d = dronePositionAt(pts, 5, (100 + seg2 / 2) / 5)!;
    expect(d.segmentIndex).toBe(1);
    expect(d.absAltM).toBeCloseTo(60, 1);
    expect((d.pos[0] - t0[0]) * M_PER_DEG_LON).toBeCloseTo(150, 0);
  });
  test('t = 0 → 1º ponto; t negativo é tratado como 0', () => {
    expect(dronePositionAt(pts, 5, 0)!.pos).toEqual(pts[0].pos);
    expect(dronePositionAt(pts, 5, -3)!.pos).toEqual(pts[0].pos);
  });
  test('depois do fim: para no último ponto com done', () => {
    const d = dronePositionAt(pts, 5, 9999)!;
    expect(d.done).toBe(true);
    expect(d.pos).toEqual(pts[2].pos);
    expect(d.absAltM).toBe(70);
    expect(d.segmentIndex).toBe(1);
  });
  test('pontos repetidos (fronteira entre partes) não travam nem dão NaN', () => {
    const rep = [pts[0], pts[1], { ...pts[1] }, pts[2]];
    const d = dronePositionAt(rep, 5, 100 / 5 + 0.001)!;
    expect(Number.isFinite(d.pos[0])).toBe(true);
    expect(d.segmentIndex).toBe(2);
    expect(pathDurationSec(rep, 5)).toBeCloseTo(pathDurationSec(pts, 5), 6);
  });
  test('um ponto só: fica nele, done; vazio → null', () => {
    const d = dronePositionAt([pts[0]], 5, 3)!;
    expect(d).toMatchObject({ pos: pts[0].pos, absAltM: 50, segmentIndex: 0, done: true });
    expect(dronePositionAt([], 5, 3)).toBeNull();
    expect(pathDurationSec([], 5)).toBe(0);
  });
  test('velocidade inválida não gera NaN', () => {
    const d = dronePositionAt(pts, 0, 10)!;
    expect(d.pos).toEqual(pts[0].pos);
    expect(pathDurationSec(pts, 0)).toBe(0);
  });
});

describe('previewWarnings / warningText', () => {
  const hill = (q: LngLat): number => (q === t0 ? 0 : q[0] > t0[0] + 50 / M_PER_DEG_LON ? 40 : 0);
  test('roda heightWarnings em cada parte (parte e ponto 0-based)', () => {
    const parts = [path(pt(0), pt(10)), path(pt(10), pt(100), pt(110, 130))];
    const w = previewWarnings(parts, t0, hill);
    expect(w).toEqual([
      { kind: 'abaixoMin', part: 1, index: 1, aglM: 8, altitudeM: 48 },
      { kind: 'acimaMax', part: 1, index: 2, aglM: 90, altitudeM: 130 },
    ]);
  });
  test('textos em pt (número de parte e ponto a partir de 1)', () => {
    expect(warningText({ kind: 'abaixoMin', part: 1, index: 11, aglM: 8, altitudeM: 48 })).toBe('Parte 2, ponto 12: só 8 m acima do terreno');
    expect(warningText({ kind: 'abaixoMin', part: 0, index: 0, aglM: 14.9, altitudeM: 48 })).toBe('Parte 1, ponto 1: só 14 m acima do terreno');
    expect(warningText({ kind: 'abaixoMin', part: 0, index: 2, aglM: -5.2, altitudeM: 48 })).toBe(t.avisoPontoAbaixoTerreno(1, 3, 6));
    expect(warningText({ kind: 'acimaMax', part: 0, index: 4, aglM: 90, altitudeM: 120.2 })).toBe('Parte 1, ponto 5: 121 m acima da decolagem, acima de 120 m');
    expect(warningText({ kind: 'semRelevo' })).toBe(t.avisoSemRelevo);
    expect(warningText({ kind: 'acimaMax', part: 0, index: 0, aglM: NaN, altitudeM: NaN })).toBe(t.avisoPontoAlturaInvalida(1, 1));
  });
  test('cota da decolagem desconhecida → aviso de relevo (não passa em silêncio), acimaMax continua', () => {
    const parts = [path(pt(0, 5), pt(10, 130))];
    const w = previewWarnings(parts, t0, (q) => (q === t0 ? null : 0));
    expect(w[0]).toEqual({ kind: 'semRelevo' });
    expect(w.slice(1)).toEqual([{ kind: 'acimaMax', part: 0, index: 1, aglM: 130, altitudeM: 130 }]);
  });
  test('cota NaN na decolagem também conta como desconhecida', () => {
    expect(previewWarnings([path(pt(0))], t0, (q) => (q === t0 ? NaN : 0))).toEqual([{ kind: 'semRelevo' }]);
  });
  test('cota de algum ponto desconhecida → aviso de relevo uma vez só', () => {
    const w = previewWarnings([path(pt(0, 5), pt(10)), path(pt(10), pt(20))], t0, (q) => (q === t0 ? 0 : null));
    expect(w).toEqual([{ kind: 'semRelevo' }]);
  });
  test('terreno plano → sem avisos', () => {
    expect(previewWarnings([path(pt(0), pt(10))], t0, () => 0)).toEqual([]);
  });
});

describe('terrainSignature', () => {
  test('muda quando a cota muda ou passa a ser conhecida; igual quando nada muda', () => {
    const parts = [path(pt(0), pt(10))];
    const a = terrainSignature(parts, t0, () => 10);
    expect(terrainSignature(parts, t0, () => 10)).toBe(a);
    expect(terrainSignature(parts, t0, () => 10.01)).toBe(a); // ruído abaixo de 0,1 m ignorado
    expect(terrainSignature(parts, t0, () => 12)).not.toBe(a);
    expect(terrainSignature(parts, t0, () => null)).not.toBe(a);
  });
});

describe('createPlaybackClock', () => {
  const setup = () => {
    let now = 1000;
    const c = createPlaybackClock(() => now);
    return { c, adv: (ms: number) => (now += ms) };
  };
  test('parado no início; play avança em tempo real × velocidade', () => {
    const { c, adv } = setup();
    c.setDuration(100);
    expect(c.timeSec()).toBe(0);
    expect(c.isPlaying()).toBe(false);
    c.play();
    adv(2000);
    expect(c.timeSec()).toBeCloseTo(2);
    c.setSpeed(5);
    adv(1000);
    expect(c.timeSec()).toBeCloseTo(7);
    c.pause();
    adv(5000);
    expect(c.timeSec()).toBeCloseTo(7);
    expect(c.isPlaying()).toBe(false);
  });
  test('chega ao fim: para em duration, done; play recomeça do zero', () => {
    const { c, adv } = setup();
    c.setDuration(10);
    c.setSpeed(10);
    c.play();
    adv(5000);
    expect(c.timeSec()).toBe(10);
    expect(c.isDone()).toBe(true);
    expect(c.isPlaying()).toBe(false);
    c.play();
    expect(c.timeSec()).toBe(0);
    expect(c.isPlaying()).toBe(true);
  });
  test('reset volta a 0 e pausa', () => {
    const { c, adv } = setup();
    c.setDuration(100);
    c.play();
    adv(3000);
    c.reset();
    adv(3000);
    expect(c.timeSec()).toBe(0);
    expect(c.isPlaying()).toBe(false);
    expect(c.speed()).toBe(1);
  });
});
