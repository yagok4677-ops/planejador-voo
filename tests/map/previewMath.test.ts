import { describe, expect, test } from 'vitest';
import {
  createPlaybackClock,
  fullTrack,
  sampledClearanceWarnings,
  withLegs,
  dronePositionAt,
  pathDurationSec,
  previewWarnings,
  terrainSignature,
  toWorldPoints,
  warningText,
} from '../../src/map/previewMath';
import { t } from '../../src/i18n/pt';
import { partSeconds } from '../../src/mission/legs';
import type { FlightPath, FlightPoint, LngLat, Mission } from '../../src/mission/types';
import { deriveView } from '../../src/ui/derive';
import { newMission } from '../../src/ui/state';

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
  test('duração = soma de max(horizontal ÷ velocidade, |Δaltura| ÷ subida) por trecho', () => {
    // 2º trecho: 100 m na horizontal (20 s) e 20 m de subida (6,7 s a 3 m/s) → 20 s
    expect(pathDurationSec(pts, 5)).toBeCloseTo(40, 1);
  });
  test('trecho vertical vai a climbMs (3 m/s), não à velocidade horizontal', () => {
    const v = [{ pos: pt(0).pos, absAltM: 0 }, { pos: pt(0).pos, absAltM: 48 }];
    expect(pathDurationSec(v, 5)).toBeCloseTo(16, 6);
    expect(pathDurationSec(v, 5, 6)).toBeCloseTo(8, 6);
    expect(dronePositionAt(v, 5, 8)!.absAltM).toBeCloseTo(24, 6);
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
    const d = dronePositionAt(pts, 5, 30)!;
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
    const w = previewWarnings(parts, t0, hill).filter((x) => 'index' in x);
    expect(w).toEqual([
      { kind: 'abaixoMin', part: 1, index: 1, aglM: 8, altitudeM: 48 },
      { kind: 'acimaMax', part: 1, index: 2, aglM: 90, altitudeM: 130 },
    ]);
  });
  test('textos em pt (número de parte e ponto a partir de 1)', () => {
    expect(warningText({ kind: 'abaixoMin', part: 1, index: 11, aglM: 8, altitudeM: 48 })).toBe('Parte 2, ponto 12: só 8 m acima do terreno');
    expect(warningText({ kind: 'abaixoMin', part: 0, index: 0, aglM: 14.9, altitudeM: 48 })).toBe('Parte 1, ponto 1: só 14 m acima do terreno');
    expect(warningText({ kind: 'abaixoMin', part: 0, index: 2, aglM: -5.2, altitudeM: 48 })).toBe('Parte 1, ponto 3: 6 m ABAIXO do terreno — o drone bateria aqui');
    expect(warningText({ kind: 'acimaMax', part: 0, index: 4, aglM: 90, altitudeM: 120.2 })).toBe('Parte 1, ponto 5: 121 m acima da decolagem, acima de 120 m');
    expect(warningText({ kind: 'semRelevo' })).toBe(t.avisoSemRelevo);
    expect(warningText({ kind: 'acimaMax', part: 0, index: 0, aglM: NaN, altitudeM: NaN })).toBe('Parte 1, ponto 1: altura inválida');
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

const east = (q: LngLat): number => (q[0] - t0[0]) * M_PER_DEG_LON;
const at = (eastM: number): LngLat => [t0[0] + eastM / M_PER_DEG_LON, t0[1]];

describe('withLegs / fullTrack (ida e volta da decolagem)', () => {
  test('decolagem no chão → sobe na vertical → reto até o 1º ponto … último → reto até cima da decolagem → desce', () => {
    const tk = at(-100);
    const tr = withLegs(path(pt(0, 48), pt(100, 60)), tk, 10, 2);
    expect(tr.map((x) => [x.leg, x.index, x.absAltM])).toEqual([
      ['ida', null, 10],
      ['ida', null, 58],
      ['rota', 0, 58],
      ['rota', 1, 70],
      ['volta', null, 70],
      ['volta', null, 10],
    ]);
    expect(tr[0].pos).toEqual(tk);
    expect(tr[1].pos).toEqual(tk);
    expect(tr[4].pos).toEqual(tk);
    expect(tr.every((x) => x.part === 2)).toBe(true);
  });
  test('sem decolagem: só a rota', () => {
    expect(withLegs(path(pt(0), pt(10)), null, 0).map((x) => x.leg)).toEqual(['rota', 'rota']);
  });
  test('espera (esperar) vira waitSec no ponto', () => {
    const p1 = { ...pt(10), actions: [{ type: 'esperar' as const, value: 7 }, { type: 'foto' as const }, { type: 'esperar' as const, value: 3 }] };
    const tr = withLegs(path(pt(0), p1), null, 0);
    expect(tr[1].waitSec).toBe(10);
    expect(tr[0].waitSec).toBe(0);
  });
  test('fullTrack: cada parte com sua ida e volta, em ordem', () => {
    const tr = fullTrack([path(pt(0), pt(10)), path(pt(10), pt(20))], at(-50), 0);
    expect(tr).toHaveLength(12);
    expect(tr.map((x) => x.part)).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
  });
});

describe('relógio do drone com esperas e trechos de decolagem', () => {
  test('drone para no ponto durante a espera', () => {
    const p1 = { ...pt(100), actions: [{ type: 'esperar' as const, value: 10 }] };
    const tr = withLegs(path(pt(0), p1, pt(200)), null, 0);
    expect(pathDurationSec(tr, 5)).toBeCloseTo(200 / 5 + 10, 1);
    const d = dronePositionAt(tr, 5, 25)!; // chegou no ponto 1 em 20 s, espera até 30 s
    expect(east(d.pos)).toBeCloseTo(100, 0);
    expect(d.done).toBe(false);
    const d2 = dronePositionAt(tr, 5, 40)!; // 10 s depois da espera = 50 m adiante
    expect(east(d2.pos)).toBeCloseTo(150, 0);
  });
  test('total da prévia = tempo de "Números" (±1 s), subida e descida incluídas nos dois', () => {
    const tk = at(-150);
    const m: Mission = {
      ...newMission('waypoints'),
      takeoff: tk,
      takeoffAuto: false,
      waypoints: [
        { pos: at(0), altitudeM: 48, actions: [] },
        { pos: at(300), altitudeM: 48, actions: [{ type: 'esperar', value: 20 }] },
        { pos: at(300).map((v, i) => (i === 1 ? v + 0.002 : v)) as LngLat, altitudeM: 48, actions: [] },
      ],
    };
    const v = deriveView(m);
    if (!v.ok) throw new Error(v.error);
    expect(v.parts).toHaveLength(1);
    const preview = pathDurationSec(fullTrack(v.parts, tk, 0), m.params.speedMs);
    expect(Math.abs(preview - v.stats.minutes * 60)).toBeLessThan(1);
    expect(Math.abs(preview - v.partMinutes[0] * 60)).toBeLessThan(1);
  });
  test('total da prévia = "Números" (±1 s) com troca de altura entre pontos dominada pela subida', () => {
    const tk = at(-50);
    const m: Mission = {
      ...newMission('waypoints'),
      takeoff: tk,
      takeoffAuto: false,
      waypoints: [
        { pos: at(0), altitudeM: 30, actions: [] },
        { pos: at(5), altitudeM: 90, actions: [] }, // 5 m na horizontal, 60 m de subida = 20 s
        { pos: at(200), altitudeM: 90, actions: [] },
      ],
    };
    const v = deriveView(m);
    if (!v.ok) throw new Error(v.error);
    const preview = pathDurationSec(fullTrack(v.parts, tk, 0), m.params.speedMs);
    expect(Math.abs(preview - v.stats.minutes * 60)).toBeLessThan(1);
    expect(preview).toBeGreaterThan(30 / 3 + 50 / 5 + 20 + 195 / 5 + 250 / 5 + 90 / 3 - 1);
  });
});

describe('sampledClearanceWarnings (a cada 10 m, inclusive entre os pontos)', () => {
  const band = (from: number, to: number, h: number) => (q: LngLat): number => {
    const e = east(q);
    return e > from && e < to ? h : 0;
  };
  test('morro no meio do trecho sob rota de 48 m → aviso entre os pontos, nenhum nos pontos', () => {
    const ground = band(35, 65, 40);
    const parts = [path(pt(0), pt(100))];
    expect(previewWarnings(parts, at(0), ground).filter((w) => 'index' in w)).toEqual([]);
    const w = sampledClearanceWarnings(withLegs(parts[0], null, 0), 0, ground);
    expect(w).toHaveLength(1); // amostras 40, 50, 60 juntadas num aviso só
    expect(w[0]).toMatchObject({ kind: 'abaixoMin', part: 0, segmentIndex: 0, leg: 'rota', from: 0, to: 1, aglM: 8 });
    if (w[0].kind !== 'abaixoMin') throw new Error();
    expect(w[0].distanceAlongM).toBeCloseTo(40, 0);
    expect(east(w[0].pos)).toBeCloseTo(40, 0);
    expect(w[0].absAltM).toBeCloseTo(48, 6);
    expect(warningText(w[0])).toBe('Parte 1, entre os pontos 1 e 2: só 8 m acima do terreno');
  });
  test('dois morros separados no mesmo trecho → dois avisos', () => {
    const g = (q: LngLat): number => (band(15, 25, 40)(q) || band(75, 85, 45)(q));
    const w = sampledClearanceWarnings(withLegs(path(pt(0), pt(100)), null, 0), 0, g);
    expect(w.map((x) => (x.kind === 'abaixoMin' ? Math.round(x.aglM) : null))).toEqual([8, 3]);
  });
  test('morro sob a ida da decolagem → aviso da ida; sob a volta → aviso da volta', () => {
    const tk = at(-100);
    const north = (q: LngLat): number => (q[1] - t0[1]) * 111320;
    const ptN = (n: number): FlightPoint => ({ ...pt(0), pos: [t0[0], t0[1] + n / 111320] });
    // morro só perto da linha da ida (a volta, na diagonal, passa longe)
    const box = (q: LngLat): number => (east(q) > -60 && east(q) < -40 && Math.abs(north(q)) < 5 ? 40 : 0);
    const ida = sampledClearanceWarnings(withLegs(path(ptN(0), ptN(100)), tk, 0), 0, box);
    expect(ida).toHaveLength(1);
    expect(ida[0]).toMatchObject({ leg: 'ida', aglM: 8 });
    expect(warningText(ida[0])).toBe('Parte 1, ida da decolagem: só 8 m acima do terreno');
    // volta: do ponto em 100 m até a decolagem em −100 m passa por 0…100
    const volta = sampledClearanceWarnings(withLegs(path(pt(0), pt(100)), tk, 0), 0, band(45, 55, 40));
    expect(volta.map((x) => (x.kind === 'abaixoMin' ? x.leg : x.kind))).toEqual(['rota', 'volta']);
    expect(warningText(volta[1])).toBe('Parte 1, volta para a decolagem: só 8 m acima do terreno');
  });
  test('subida/descida vertical na própria decolagem não é amostrada', () => {
    const tk = at(-100);
    // decolagem com cota 0 e chão 0: no chão o AGL é 0, mas isso é o pouso/decolagem, não aviso
    expect(sampledClearanceWarnings(withLegs(path(pt(0), pt(100)), tk, 0), 0, () => 0)).toEqual([]);
  });
  test('terreno plano → nenhum aviso', () => {
    expect(sampledClearanceWarnings(fullTrack([path(pt(0), pt(500))], at(-200), 0), 0, () => 0)).toEqual([]);
  });
  test('cota desconhecida numa amostra ou na decolagem → aviso de relevo (falha fechada)', () => {
    const g = (q: LngLat): number | null => (east(q) > 45 && east(q) < 55 ? null : 0);
    expect(sampledClearanceWarnings(withLegs(path(pt(0), pt(100)), null, 0), 0, g)).toEqual([{ kind: 'semRelevo' }]);
    expect(sampledClearanceWarnings(withLegs(path(pt(0), pt(100)), null, 0), null, () => 0)).toEqual([{ kind: 'semRelevo' }]);
    expect(sampledClearanceWarnings(withLegs(path(pt(0), pt(100)), null, 0), 0, (q) => (east(q) > 45 && east(q) < 55 ? NaN : 0))).toEqual([{ kind: 'semRelevo' }]);
  });
  test('previewWarnings junta avisos dos pontos e dos trechos (com ida e volta)', () => {
    const tk = at(-100);
    const g = (q: LngLat): number => (east(q) > -60 && east(q) < -40 ? 40 : east(q) > 95 ? 40 : 0);
    const w = previewWarnings([path(pt(0), pt(100))], tk, g);
    const texts = w.map((x) => warningText(x));
    expect(texts).toContain('Parte 1, ponto 2: só 8 m acima do terreno');
    expect(texts).toContain('Parte 1, ida da decolagem: só 8 m acima do terreno');
  });
});

describe('terrainSignature cobre as amostras entre os pontos', () => {
  test('relevo que carrega só no meio do trecho muda a assinatura', () => {
    const parts = [path(pt(0), pt(100))];
    const mid = (v: number | null) => (q: LngLat): number | null => (east(q) > 45 && east(q) < 55 ? v : 0);
    expect(terrainSignature(parts, t0, mid(null))).not.toBe(terrainSignature(parts, t0, mid(0)));
  });
});

describe('sampledClearanceWarnings: decolagem em cota alta e passo da amostragem', () => {
  const ridge = (from: number, to: number, h: number, base: number) => (q: LngLat): number => {
    const e = east(q);
    return e > from && e < to ? h : base;
  };
  test('decolagem a 30 m, rota a 48 m (78 m abs.): chão 60 → AGL 18 sem aviso; chão 70 → AGL 8 com aviso', () => {
    const tr = withLegs(path(pt(0), pt(100)), null, 30);
    expect(sampledClearanceWarnings(tr, 30, ridge(35, 65, 60, 30))).toEqual([]);
    const w = sampledClearanceWarnings(tr, 30, ridge(35, 65, 70, 30));
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ kind: 'abaixoMin', leg: 'rota', aglM: 8 });
  });
  test('stepM é respeitado: morro de 6 m de largura entre amostras de 10 m só aparece com passo de 5 m', () => {
    const tr = withLegs(path(pt(0), pt(100)), null, 0);
    const g = ridge(42, 48, 40, 0);
    expect(sampledClearanceWarnings(tr, 0, g, 10)).toEqual([]);
    const w = sampledClearanceWarnings(tr, 0, g, 5);
    expect(w).toHaveLength(1);
    if (w[0].kind !== 'abaixoMin') throw new Error();
    expect(w[0].distanceAlongM).toBeCloseTo(45, 0);
    expect(w[0].aglM).toBeCloseTo(8, 6);
  });
});

describe('acima de 120 m sobre o terreno (decolagem no alto do morro)', () => {
  const valley = (from: number, to: number) => (q: LngLat): number => {
    const e = east(q);
    return e > from && e < to ? 0 : 50;
  };
  test('vale entre os pontos → aviso no trecho com o MAIOR AGL', () => {
    const tr = withLegs(path(pt(0, 100), pt(200, 100)), null, 50);
    const g = (q: LngLat): number => {
      const e = east(q);
      return e > 50 && e < 150 ? (e > 95 && e < 105 ? -10 : 0) : 50;
    };
    const w = sampledClearanceWarnings(tr, 50, g);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ kind: 'acimaMaxSolo', leg: 'rota', from: 0, to: 1, aglM: 160 });
    if (w[0].kind === 'semRelevo') throw new Error();
    expect(w[0].distanceAlongM).toBeCloseTo(100, 0);
    expect(warningText(w[0])).toBe('Parte 1, entre os pontos 1 e 2: 160 m acima do terreno (limite 120 m)');
  });
  test('terreno plano → nenhum aviso', () => {
    expect(sampledClearanceWarnings(withLegs(path(pt(0, 100), pt(200, 100)), null, 50), 50, () => 50)).toEqual([]);
  });
  test('rota acima de 120 m da decolagem em terreno plano: trechos não repetem o aviso dos pontos', () => {
    expect(sampledClearanceWarnings(withLegs(path(pt(0, 130), pt(200, 130)), null, 0), 0, () => 0)).toEqual([]);
  });
  test('previewWarnings: decolagem a 50 m, rota a 100 m sobre vale a 0 m → pontos e trechos em vermelho, texto pt', () => {
    const w = previewWarnings([path(pt(0, 100), pt(200, 100))], t0, valley(5, 1e9));
    const texts = w.map((x) => warningText(x));
    expect(texts).toContain('Parte 1, ponto 2: 150 m acima do terreno (limite 120 m)');
    expect(w.some((x) => x.kind === 'acimaMaxSolo' && !('index' in x))).toBe(true);
    expect(previewWarnings([path(pt(0, 100), pt(200, 100))], t0, () => 50)).toEqual([]);
  });
  test('texto arredonda para o lado pior; altura inválida', () => {
    expect(warningText({ kind: 'acimaMaxSolo', part: 0, index: 6, aglM: 149.2, altitudeM: 100 })).toBe('Parte 1, ponto 7: 150 m acima do terreno (limite 120 m)');
    expect(warningText({ kind: 'acimaMaxSolo', part: 0, index: 0, aglM: NaN, altitudeM: NaN })).toBe('Parte 1, ponto 1: altura inválida');
  });
  test('prévia e tempo da parte iguais também acima de 5 m/s (ida na velocidade de trânsito)', () => {
    const tk: LngLat = [-44.2, -2.552];
    const part = { points: [
      { pos: [-44.2, -2.55] as LngLat, altitudeM: 48, headingDeg: null, gimbalPitchDeg: -90, actions: [] },
      { pos: [-44.197, -2.55] as LngLat, altitudeM: 48, headingDeg: null, gimbalPitchDeg: -90, actions: [] },
    ], photoIntervalM: null };
    expect(pathDurationSec(fullTrack([part], tk, 0), 8, 3)).toBeCloseTo(partSeconds(part, 8, 3, tk), 6);
  });
});
