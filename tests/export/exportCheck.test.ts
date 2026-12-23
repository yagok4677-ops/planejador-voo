import { describe, expect, it } from 'vitest';
import { canDownload } from '../../src/export/gate';
import { planParts, prepareExport } from '../../src/export/exportCheck';
import { parseKmz } from '../../src/export/parseKmz';
import { t } from '../../src/i18n/pt';
import { MINI5PRO } from '../../src/drone/mini5pro';
import type { LngLat, MissionMode } from '../../src/mission/types';
import { CENTER, missionOf } from './fixtures';

const LIMITS = { batteryMinutes: 20, maxWaypoints: MINI5PRO.maxWaypoints, climbMs: MINI5PRO.climbMs };
const flat = (): number => 0;
const unknown = (): null => null;
const NOW = 1_700_000_000_000;

describe('prepareExport', () => {
  it.each(['area', 'gradeDupla', 'orbita', 'waypoints'] as MissionMode[])('%s em terreno plano: sem bloqueios, um arquivo por parte, relido igual', async (mode) => {
    const m = missionOf(mode);
    const plan = await prepareExport(m, LIMITS, flat, { nowMs: NOW });
    expect(plan.gate.blocks).toEqual([]);
    const pp = planParts(m, LIMITS);
    if (!pp.ok) throw new Error();
    expect(plan.files.map((f) => f.number)).toEqual(pp.parts.map((_p, i) => i + 1));
    for (const f of plan.files) {
      expect(f.total).toBe(pp.parts.length);
      const parsed = await parseKmz(f.bytes);
      expect(parsed.points).toHaveLength(f.waypoints);
      expect(f.minutes).toBeGreaterThan(0);
    }
  });

  it('relevo desconhecido (sem mapa) → bloqueia, sem arquivos', async () => {
    const plan = await prepareExport(missionOf('waypoints'), LIMITS, unknown, { nowMs: NOW });
    expect(plan.gate.blocks).toContain(t.bloqueioSemRelevo);
    expect(plan.files).toEqual([]);
    expect(canDownload(plan.gate, new Set(['formato', 'rth', 'bateria', 'pessoas', 'obstaculos', 'visada', 'naoSalvar']))).toBe(false);
  });

  it('missão salva/importada com velocidade 50 → refaz com buildMission e bloqueia', async () => {
    const m = missionOf('waypoints');
    const plan = await prepareExport({ ...m, params: { ...m.params, speedMs: 50 } }, LIMITS, flat, { nowMs: NOW });
    expect(plan.gate.blocks).toContain(t.erroVelocidadeMax);
    expect(plan.files).toEqual([]);
  });

  it('sem decolagem → bloqueia', async () => {
    const plan = await prepareExport({ ...missionOf('waypoints'), takeoff: null }, LIMITS, flat, { nowMs: NOW });
    expect(plan.gate.blocks).toContain(t.bloqueioSemDecolagem);
    expect(plan.files).toEqual([]);
  });

  it('morro perto do 2º ponto → abaixoMin vira confirmação; arquivos saem mas o download exige a confirmação', async () => {
    const m = missionOf('waypoints');
    const hill: LngLat = m.waypoints[1].pos;
    const ground = (p: LngLat): number => (Math.abs(p[0] - hill[0]) < 0.0002 && Math.abs(p[1] - hill[1]) < 0.0002 ? 50 : 0);
    const plan = await prepareExport(m, LIMITS, ground, { nowMs: NOW });
    expect(plan.gate.blocks).toEqual([]);
    expect(plan.gate.confirmations.some((c) => c.id.startsWith('abaixoMin:p0'))).toBe(true);
    expect(plan.files.length).toBe(1);
    const base = new Set(plan.gate.checklist.map((c) => c.id));
    expect(canDownload(plan.gate, base)).toBe(false);
    expect(canDownload(plan.gate, new Set([...base, ...plan.gate.confirmations.map((c) => c.id)]))).toBe(true);
  });

  it('parte acima da bateria → confirmação por parte', async () => {
    const far: LngLat = [CENTER[0] + 0.05, CENTER[1]]; // ~5,5 km: um trecho sozinho passa de 5 min
    const m = missionOf('waypoints', {
      waypoints: [
        { pos: CENTER, altitudeM: 40, actions: [] },
        { pos: far, altitudeM: 40, actions: [] },
      ],
    });
    const plan = await prepareExport(m, { ...LIMITS, batteryMinutes: 5 }, flat, { nowMs: NOW });
    expect(plan.gate.confirmations.some((c) => c.id.startsWith('bateria:'))).toBe(true);
  });

  it('decolagem automática e fotos por intervalo entram no checklist', async () => {
    const m = missionOf('area', { takeoffAuto: true });
    const plan = await prepareExport(m, LIMITS, flat, { nowMs: NOW });
    const ids = plan.gate.checklist.map((c) => c.id);
    expect(ids).toContain('decolagem');
    expect(ids).toContain('intervaloFotos');
  });

  it('limite de pontos pequeno → várias partes, todas ≤ limite', async () => {
    const m = missionOf('orbita');
    const plan = await prepareExport(m, { ...LIMITS, maxWaypoints: 7 }, flat, { nowMs: NOW });
    expect(plan.files.length).toBeGreaterThan(1);
    expect(plan.files.every((f) => f.waypoints <= 7)).toBe(true);
    expect(plan.gate.blocks).toEqual([]);
  });

  it('altura acima de 120 m → confirmação acimaMax (não bloqueia)', async () => {
    const m = missionOf('waypoints');
    const plan = await prepareExport({ ...m, waypoints: m.waypoints.map((w, i) => (i === 2 ? { ...w, altitudeM: 130 } : w)) }, LIMITS, flat, { nowMs: NOW });
    expect(plan.gate.blocks).toEqual([]);
    expect(plan.gate.confirmations.some((c) => c.id === 'acimaMax:p0:i2')).toBe(true);
  });

  it('área padrão (4,0 m/s, fotos a cada 2 s) exporta sem bloqueio', async () => {
    const plan = await prepareExport(missionOf('area'), LIMITS, flat, { nowMs: NOW });
    expect(plan.gate.blocks).toEqual([]);
    expect(plan.gate.checklist.find((c) => c.id === 'intervaloFotos')?.text).toBe(t.checkIntervaloFotos(2));
  });
  it('área a 5 m/s com fotos a cada 2 s → bloqueia citando 4,0 m/s, sem arquivos', async () => {
    const m = missionOf('area');
    const plan = await prepareExport({ ...m, params: { ...m.params, speedMs: 5 } }, LIMITS, flat, { nowMs: NOW });
    expect(plan.gate.blocks).toContain(t.bloqueioIntervaloFotos(2, '4,0'));
    expect(plan.files).toEqual([]);
  });
  it('fotos a cada 5 s a 48 m: 1,6 m/s passa, 1,7 m/s bloqueia', async () => {
    const m = missionOf('gradeDupla');
    const at = (speedMs: number) => prepareExport({ ...m, params: { ...m.params, speedMs, photoIntervalS: 5 } }, LIMITS, flat, { nowMs: NOW });
    expect((await at(1.6)).gate.blocks).toEqual([]);
    expect((await at(1.7)).gate.blocks).toEqual([t.bloqueioIntervaloFotos(5, '1,6')]);
  });
});
