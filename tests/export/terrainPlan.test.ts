import { describe, expect, it } from 'vitest';
import { elevationLookup, groupForViews, pointKey, terrainQueryPoints, viewSpanDeg, PROBE_MIN_ZOOM } from '../../src/export/terrainPlan';
import { previewWarnings } from '../../src/map/previewMath';
import { buildMission } from '../../src/mission/build';
import { splitPath } from '../../src/mission/split';
import type { LngLat } from '../../src/mission/types';
import { missionOf } from './fixtures';

function setup(mode: 'area' | 'orbita' | 'waypoints' = 'waypoints') {
  const m = missionOf(mode);
  const r = buildMission(m);
  if (!r.ok) throw new Error(r.error);
  return { m, parts: splitPath(r.path, m.params, { batteryMinutes: 20, maxWaypoints: 200, climbMs: 3 }, m.takeoff) };
}

const hilly = (p: LngLat): number => 10 + Math.sin(p[0] * 5000) * 20 + Math.cos(p[1] * 7000) * 15;

describe('terrainQueryPoints', () => {
  it('inclui decolagem, todos os pontos e as amostras de 10 m (sem repetir)', () => {
    const { m, parts } = setup();
    const pts = terrainQueryPoints(parts, m.takeoff!);
    const keys = new Set(pts.map(pointKey));
    expect(keys.size).toBe(pts.length);
    expect(keys.has(pointKey(m.takeoff!))).toBe(true);
    for (const pt of parts.flatMap((p) => p.points)) expect(keys.has(pointKey(pt.pos))).toBe(true);
    expect(pts.length).toBeGreaterThan(30); // trechos de ~110 m → amostras a cada 10 m
  });

  it.each(['area', 'orbita', 'waypoints'] as const)('%s: com as cotas amostradas, os avisos são idênticos aos do relevo direto', (mode) => {
    const { m, parts } = setup(mode);
    const samples = new Map<string, number | null>();
    for (const p of terrainQueryPoints(parts, m.takeoff!)) samples.set(pointKey(p), hilly(p));
    const direct = previewWarnings(parts, m.takeoff!, hilly);
    const viaSamples = previewWarnings(parts, m.takeoff!, elevationLookup(samples));
    expect(viaSamples).toEqual(direct);
    expect(direct.some((w) => w.kind === 'semRelevo')).toBe(false);
  });

  it('ponto não amostrado → null (falha fechada: semRelevo)', () => {
    const { m, parts } = setup();
    const look = elevationLookup(new Map());
    expect(look(m.takeoff!)).toBeNull();
    expect(previewWarnings(parts, m.takeoff!, look)[0]).toEqual({ kind: 'semRelevo' });
  });

  it('amostra NaN vira null', () => {
    const look = elevationLookup(new Map([[pointKey([1, 2]), Number.NaN]]));
    expect(look([1, 2])).toBeNull();
  });
});

describe('groupForViews / viewSpanDeg', () => {
  it('cada ponto cai em exatamente um grupo, a menos de meia janela do centro', () => {
    const { m, parts } = setup('area');
    const pts = terrainQueryPoints(parts, m.takeoff!);
    const span = { lng: 0.0007, lat: 0.0005 };
    const groups = groupForViews(pts, span);
    expect(groups.reduce((s, g) => s + g.points.length, 0)).toBe(pts.length);
    expect(groups.length).toBeGreaterThan(1);
    for (const g of groups) {
      for (const p of g.points) {
        expect(Math.abs(p[0] - g.center[0])).toBeLessThanOrEqual(span.lng / 2 + 1e-12);
        expect(Math.abs(p[1] - g.center[1])).toBeLessThanOrEqual(span.lat / 2 + 1e-12);
      }
    }
  });
  it('janela no zoom 14 com 400×700 px no equador ≈ 0,0275° × 0,048°', () => {
    const s = viewSpanDeg(400, 700, 14, 0);
    expect(s.lng).toBeCloseTo((400 * 360) / (512 * 2 ** 14), 10);
    expect(s.lat).toBeCloseTo((700 * 360) / (512 * 2 ** 14), 6);
    expect(viewSpanDeg(400, 700, 14, 60).lat).toBeLessThan(s.lat);
    expect(PROBE_MIN_ZOOM).toBe(13);
  });
  it('janela inválida → erro', () => {
    expect(() => groupForViews([[0, 0]], { lng: 0, lat: 1 })).toThrow();
  });
});
