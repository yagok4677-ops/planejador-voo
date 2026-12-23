import { describe, expect, test } from 'vitest';
import { buildArea, buildGradeDupla, defaultParams } from '../../src/mission/area';
import { t } from '../../src/i18n/pt';
import type { LngLat } from '../../src/mission/types';
import { distM, gravataBorboleta, quadradoDeLado } from '../helpers/geo';

const C: LngLat = [-44.2, -2.55];
const sq100 = quadradoDeLado(100, C);
const M_PER_DEG_LAT = (Math.PI / 180) * 6371008.8;
const M_PER_DEG_LON = M_PER_DEG_LAT * Math.cos((C[1] * Math.PI) / 180);

function ok(r: ReturnType<typeof buildArea>) {
  if (!r.ok) throw new Error(r.error);
  return r.path;
}

describe('defaultParams', () => {
  test('área: velocidade padrão = min(5, distância entre fotos ÷ 2 s), para baixo em 0,1 (≈4,0 a 48 m/83 %); fotos a cada 2 s', () =>
    expect(defaultParams('area')).toEqual({
      altitudeM: 48, frontOverlapPct: 83, sideOverlapPct: 75, angleDeg: 0, gimbalPitchDeg: -90, speedMs: 4, marginM: 0, photoIntervalS: 2,
    }));
  test('grade dupla usa gimbal -60', () => {
    expect(defaultParams('gradeDupla')).toEqual({ ...defaultParams('area'), gimbalPitchDeg: -60 });
  });
  test('órbita', () =>
    expect(defaultParams('orbita')).toEqual({
      altitudeM: 40, frontOverlapPct: 83, sideOverlapPct: 75, angleDeg: 0, gimbalPitchDeg: -30, speedMs: 3, marginM: 0,
    }));
  test('waypoints', () =>
    expect(defaultParams('waypoints')).toEqual({
      altitudeM: 48, frontOverlapPct: 83, sideOverlapPct: 75, angleDeg: 0, gimbalPitchDeg: -90, speedMs: 5, marginM: 0,
    }));
});

describe('buildArea', () => {
  test('6 faixas, 12 pontos, zigue-zague', () => {
    const p = ok(buildArea(sq100, defaultParams('area')));
    expect(p.points.length).toBe(12);
    // faixas norte-sul: longitude constante dentro da faixa
    const [a0, a1, b0, b1] = p.points;
    expect(a0.pos[0]).toBeCloseTo(a1.pos[0], 9);
    expect(b0.pos[0]).toBeCloseTo(b1.pos[0], 9);
    const dir1 = Math.sign(a1.pos[1] - a0.pos[1]);
    const dir2 = Math.sign(b1.pos[1] - b0.pos[1]);
    expect(dir1).not.toBe(0);
    expect(dir2).toBe(-dir1);
    // faixa 2 começa onde a 1 termina (mesmo lado)
    expect(b0.pos[1]).toBeCloseTo(a1.pos[1], 9);
  });

  test('intervalo de foto', () => {
    expect(ok(buildArea(sq100, defaultParams('area'))).photoIntervalM).toBeCloseTo(8.16, 2);
  });

  test('primeira faixa a meio espaçamento (9 m) da borda e faixas a 18 m', () => {
    const p = ok(buildArea(sq100, defaultParams('area')));
    const west = sq100[0][0];
    const lons = p.points.filter((_, i) => i % 2 === 0).map((q) => q.pos[0]);
    expect((lons[0] - west) * M_PER_DEG_LON).toBeCloseTo(9, 0);
    for (let i = 1; i < lons.length; i++) {
      expect(Math.abs((lons[i] - lons[i - 1]) * M_PER_DEG_LON)).toBeGreaterThan(17.5);
      expect(Math.abs((lons[i] - lons[i - 1]) * M_PER_DEG_LON)).toBeLessThan(18.5);
    }
    // faixas vão de borda a borda do quadrado (~100 m)
    expect(distM(p.points[0].pos, p.points[1].pos)).toBeGreaterThan(99);
    expect(distM(p.points[0].pos, p.points[1].pos)).toBeLessThan(101);
  });

  test('angleDeg 90: faixas leste-oeste (latitude constante)', () => {
    const p = ok(buildArea(sq100, { ...defaultParams('area'), angleDeg: 90 }));
    expect(p.points.length).toBe(12);
    for (let i = 0; i < p.points.length; i += 2) {
      expect(Math.abs(p.points[i].pos[1] - p.points[i + 1].pos[1]) * M_PER_DEG_LAT).toBeLessThan(0.5);
      expect(Math.abs(p.points[i].pos[0] - p.points[i + 1].pos[0]) * M_PER_DEG_LON).toBeGreaterThan(95);
    }
    // varredura começa pela borda norte (perpendicular à direita do rumo 90° = sul)
    const north = sq100[2][1];
    expect((north - p.points[0].pos[1]) * M_PER_DEG_LAT).toBeCloseTo(9, 0);
  });

  test('campos dos pontos', () => {
    const params = { ...defaultParams('area'), altitudeM: 60, gimbalPitchDeg: -80 };
    const p = ok(buildArea(sq100, params));
    for (const q of p.points) {
      expect(q.headingDeg).toBeNull();
      expect(q.gimbalPitchDeg).toBe(-80);
      expect(q.altitudeM).toBe(60);
      expect(q.actions).toEqual([]);
    }
  });

  test('aceita anel fechado (vértice repetido)', () => {
    const closed = [...sq100, sq100[0]];
    expect(ok(buildArea(closed, defaultParams('area'))).points.length).toBe(12);
  });

  test('margem expande a área e aumenta as faixas', () => {
    const p = ok(buildArea(sq100, { ...defaultParams('area'), marginM: 20 }));
    expect(p.points.length).toBeGreaterThan(12);
    expect(distM(p.points[0].pos, p.points[1].pos)).toBeGreaterThan(130);
  });

  test('polígono côncavo: uma faixa por linha, da primeira entrada à última saída', () => {
    // "U" aberto para o norte, ~100 m
    const u = (x: number, y: number): LngLat => [C[0] + x / M_PER_DEG_LON, C[1] + y / M_PER_DEG_LAT];
    const poly = [u(0, 0), u(100, 0), u(100, 100), u(70, 100), u(70, 30), u(30, 30), u(30, 100), u(0, 100)];
    // faixas leste-oeste: acima de y=30 cada faixa cruza o vão (x 30..70) -> 2 segmentos, mas deve sair 1 faixa de ~100 m
    const p = ok(buildArea(poly, { ...defaultParams('area'), angleDeg: 90 }));
    expect(p.points.length).toBe(12); // 6 faixas x 2 pontos
    let atravessaVao = 0;
    for (let i = 0; i < p.points.length; i += 2) {
      const y = (p.points[i].pos[1] - C[1]) * M_PER_DEG_LAT;
      const len = distM(p.points[i].pos, p.points[i + 1].pos);
      if (y > 30) { expect(len).toBeGreaterThan(99); atravessaVao++; }
    }
    expect(atravessaVao).toBeGreaterThanOrEqual(3);
  });

  test('ângulo oblíquo (30°): rumo das faixas e espaçamento de 18 m', () => {
    const toXY = (q: LngLat): [number, number] => [(q[0] - C[0]) * M_PER_DEG_LON, (q[1] - C[1]) * M_PER_DEG_LAT];
    const rect: LngLat[] = [[-100, -50], [100, -50], [100, 50], [-100, 50]].map(
      ([x, y]) => [C[0] + x / M_PER_DEG_LON, C[1] + y / M_PER_DEG_LAT] as LngLat,
    );
    const p = ok(buildArea(rect, { ...defaultParams('area'), angleDeg: 30 }));
    expect(p.points.length).toBeGreaterThanOrEqual(12);
    const lines: [[number, number], [number, number]][] = [];
    for (let i = 0; i < p.points.length; i += 2) {
      const a = toXY(p.points[i].pos), b = toXY(p.points[i + 1].pos);
      const bearing = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
      const diff30 = Math.abs(bearing - 30), diffOpp = Math.abs(bearing - (-150));
      expect(Math.min(diff30, diffOpp)).toBeLessThan(0.5);
      lines.push([a, b]);
    }
    const n: [number, number] = [Math.cos(Math.PI / 6), -Math.sin(Math.PI / 6)];
    for (let i = 1; i < lines.length; i++) {
      const du = (lines[i][0][0] - lines[i - 1][0][0]) * n[0] + (lines[i][0][1] - lines[i - 1][0][1]) * n[1];
      expect(Math.abs(Math.abs(du) - 18)).toBeLessThan(0.5);
    }
  });

  test('faixa estreita (5 × 1000 m): uma linha central', () => {
    const strip: LngLat[] = [[0, -500], [5, -500], [5, 500], [0, 500]].map(
      ([x, y]) => [C[0] + x / M_PER_DEG_LON, C[1] + y / M_PER_DEG_LAT] as LngLat,
    );
    const p = ok(buildArea(strip, defaultParams('area')));
    expect(p.points.length).toBe(2);
    expect((p.points[0].pos[0] - C[0]) * M_PER_DEG_LON).toBeCloseTo(2.5, 1);
    expect(distM(p.points[0].pos, p.points[1].pos)).toBeGreaterThan(999);
  });

  test('polígono com 2 pontos', () =>
    expect(buildArea(sq100.slice(0, 2), defaultParams('area'))).toEqual({ ok: false, error: t.erroPoligonoPoucosPontos }));

  test('pontos repetidos contam como um só', () =>
    expect(buildArea([sq100[0], sq100[1], sq100[1], sq100[0]], defaultParams('area'))).toEqual({ ok: false, error: t.erroPoligonoPoucosPontos }));

  test('polígono auto-intersectado', () =>
    expect(buildArea(gravataBorboleta, defaultParams('area'))).toEqual({ ok: false, error: t.erroPoligonoAutoIntersectado }));

  test('polígono menor que uma foto', () =>
    expect(buildArea(quadradoDeLado(5, C), defaultParams('area'))).toEqual({ ok: false, error: t.erroPoligonoPequeno }));

  test('parâmetros inválidos: não lança, devolve erro pt', () => {
    expect(buildArea(sq100, { ...defaultParams('area'), sideOverlapPct: 99 })).toEqual({ ok: false, error: t.erroSobreposicao });
    expect(buildArea(sq100, { ...defaultParams('area'), altitudeM: 0 })).toEqual({ ok: false, error: t.erroAltitude });
  });
});

describe('buildGradeDupla', () => {
  test('dobra as faixas e usa -60°', () => {
    const p = ok(buildGradeDupla(sq100, defaultParams('gradeDupla')));
    expect(p.points.length).toBe(24);
    expect(p.points[0].gimbalPitchDeg).toBe(-60);
    expect(p.photoIntervalM).toBeCloseTo(8.16, 2);
  });

  test('segunda metade é perpendicular à primeira', () => {
    const p = ok(buildGradeDupla(sq100, defaultParams('gradeDupla')));
    const a = p.points[0].pos, b = p.points[1].pos; // norte-sul
    const c = p.points[12].pos, d = p.points[13].pos; // leste-oeste
    expect(Math.abs(a[0] - b[0]) * M_PER_DEG_LON).toBeLessThan(0.5);
    expect(Math.abs(c[1] - d[1]) * M_PER_DEG_LAT).toBeLessThan(0.5);
  });

  test('erros propagam', () => {
    expect(buildGradeDupla(sq100.slice(0, 2), defaultParams('gradeDupla'))).toEqual({ ok: false, error: t.erroPoligonoPoucosPontos });
  });
});
