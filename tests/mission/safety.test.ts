import { describe, expect, test } from 'vitest';
import { heightWarnings, partBudgetWarnings } from '../../src/mission/safety';
import { defaultParams } from '../../src/mission/area';
import type { FlightPath, FlightPoint, LngLat } from '../../src/mission/types';

const t0: LngLat = [-44.2, -2.55];
const M_PER_DEG_LON = 111319.49 * Math.cos((t0[1] * Math.PI) / 180);
const pt = (eastM: number, altitudeM = 48): FlightPoint => ({
  pos: [t0[0] + eastM / M_PER_DEG_LON, t0[1]], altitudeM, headingDeg: null, gimbalPitchDeg: -90, actions: [],
});
const path = (...pts: FlightPoint[]): FlightPath => ({ points: pts, photoIntervalM: 10 });
const p = { ...defaultParams('area'), speedMs: 5 };

describe('heightWarnings', () => {
  test('morro de 40 m sob voo a 48 m → abaixoMin', () => {
    const w = heightWarnings(path(pt(0), pt(100)), t0, (q) => (q[0] > t0[0] + 1e-6 ? 40 : 0));
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ index: 1, kind: 'abaixoMin', aglM: 8 });
  });
  test('130 m → acimaMax', () => {
    const w = heightWarnings(path(pt(0, 130)), t0, () => 0);
    expect(w).toEqual([{ index: 0, kind: 'acimaMax', aglM: 130 }]);
  });
  test('terreno plano a 48 m → sem avisos', () => {
    expect(heightWarnings(path(pt(0), pt(50)), t0, () => 0)).toEqual([]);
  });
  test('cota do terreno indisponível → ignora AGL', () => {
    expect(heightWarnings(path(pt(0, 5)), t0, () => null)).toEqual([]);
  });
  test('cota da decolagem indisponível → ignora AGL mas mantém acimaMax', () => {
    const w = heightWarnings(path(pt(0, 5), pt(10, 130)), t0, (q) => (q === t0 ? null : 0));
    expect(w).toEqual([{ index: 1, kind: 'acimaMax', aglM: 130 }]);
  });
  test('exatamente 15 m e 120 m → sem aviso', () => {
    expect(heightWarnings(path(pt(0, 15), pt(10, 120)), t0, () => 0)).toEqual([]);
  });
  test('um ponto pode gerar acimaMax e abaixoMin (nessa ordem)', () => {
    const w = heightWarnings(path(pt(0, 130)), t0, (q) => (q === t0 ? 0 : 120));
    expect(w.map((x) => x.kind)).toEqual(['acimaMax', 'abaixoMin']);
    expect(w[0].aglM).toBe(10);
  });
  test('decolagem em cota diferente: AGL = cotaDecolagem + alt − terreno', () => {
    const w = heightWarnings(path(pt(0, 20)), t0, (q) => (q === t0 ? 10 : 25));
    expect(w).toEqual([{ index: 0, kind: 'abaixoMin', aglM: 5 }]);
  });
  test('altitude não finita → falha fechada (acimaMax, acimaMaxSolo e abaixoMin)', () => {
    const w = heightWarnings(path(pt(0, NaN)), t0, () => 0);
    expect(w.map((x) => x.kind)).toEqual(['acimaMax', 'acimaMaxSolo', 'abaixoMin']);
    const w2 = heightWarnings(path(pt(0, NaN)), t0, () => null);
    expect(w2.map((x) => x.kind)).toEqual(['acimaMax']);
  });
  test('decolagem no alto do morro: 100 m acima da decolagem sobre vale 50 m mais baixo → 150 m acima do terreno', () => {
    const w = heightWarnings(path(pt(0, 100), pt(100, 100)), t0, (q) => (q === t0 ? 50 : 0));
    expect(w).toEqual([
      { index: 0, kind: 'acimaMaxSolo', aglM: 150 },
      { index: 1, kind: 'acimaMaxSolo', aglM: 150 },
    ]);
  });
  test('terreno plano a 100 m → sem aviso de altura sobre o terreno', () => {
    expect(heightWarnings(path(pt(0, 100), pt(100, 100)), t0, () => 50)).toEqual([]);
  });
  test('exatamente 120 m sobre o terreno → sem aviso', () => {
    expect(heightWarnings(path(pt(0, 100)), t0, (q) => (q === t0 ? 20 : 0))).toEqual([]);
  });
  test('cota do ponto desconhecida → sem acimaMaxSolo (só onde o terreno é conhecido)', () => {
    expect(heightWarnings(path(pt(0, 100)), t0, (q) => (q === t0 ? 50 : null))).toEqual([]);
  });
  test('acima de 120 m da decolagem em terreno plano: só acimaMax (sem repetir acimaMaxSolo); no vale, os dois', () => {
    expect(heightWarnings(path(pt(0, 130)), t0, () => 0).map((x) => x.kind)).toEqual(['acimaMax']);
    const w = heightWarnings(path(pt(0, 130)), t0, (q) => (q === t0 ? 30 : 0));
    expect(w).toEqual([
      { index: 0, kind: 'acimaMax', aglM: 160 },
      { index: 0, kind: 'acimaMaxSolo', aglM: 160 },
    ]);
  });
  test('rota vazia → []', () => {
    expect(heightWarnings(path(), t0, () => 0)).toEqual([]);
  });
});

import { pathLengthM } from '../../src/mission/stats';
const exactLen = (x: FlightPath): number => pathLengthM(x.points);

describe('partBudgetWarnings', () => {
  const line = (n: number, step: number): FlightPath => path(...Array.from({ length: n }, (_, i) => pt(i * step)));
  test('parte dentro do orçamento → []', () => {
    expect(partBudgetWarnings([line(10, 50)], p, null)).toEqual([]);
  });
  test('trecho único longo → sinalizado', () => {
    const w = partBudgetWarnings([line(2, 50), line(2, 7000)], p, null);
    expect(w).toHaveLength(1);
    expect(w[0].part).toBe(1);
    expect(w[0].minutes).toBeCloseTo(7000 / 5 / 60, 0);
  });
  test('trechos de decolagem empurram a parte para além do orçamento', () => {
    const part = path(pt(5000), pt(5100)); // rota curta, mas longe da decolagem
    expect(partBudgetWarnings([part], p, null)).toEqual([]);
    const w = partBudgetWarnings([part], p, t0);
    expect(w).toHaveLength(1);
    expect(w[0].minutes).toBeGreaterThan(20);
  });
  test('exatamente no limite (20 min) não é sinalizado', () => {
    const exact = path(pt(0), pt(6000)); // ~6000 m a 5 m/s = 20 min
    const q = { ...p, speedMs: exactLen(exact) / 1200 * (1 + 1e-12) }; // 20 min + erro de ponto flutuante
    expect(partBudgetWarnings([exact], q, null)).toEqual([]);
  });
  test('subida/descida vertical da decolagem empurra a parte para além do orçamento', () => {
    // ida e volta na rota: 5900 m a 5 m/s = 1180 s; subida e descida de 100 m a 3 m/s = 66,7 s → 1246,7 s
    const part = path(pt(0, 100), pt(2950, 100), pt(0, 100));
    expect(partBudgetWarnings([part], p, null)).toEqual([]);
    const w = partBudgetWarnings([part], p, t0);
    expect(w).toHaveLength(1);
    expect(w[0].minutes * 60).toBeCloseTo(exactLen(part) / 5 + 200 / 3, 1);
  });
  test('tempo não finito (altura NaN) é sinalizado (falha fechada)', () => {
    expect(partBudgetWarnings([path(pt(0, NaN), pt(100, NaN))], p, t0)).toHaveLength(1);
  });
  test('parte vazia não quebra', () => {
    expect(partBudgetWarnings([path()], p, t0)).toEqual([]);
  });
});
