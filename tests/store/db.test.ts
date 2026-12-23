import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test } from 'vitest';
import { clear, createStore } from 'idb-keyval';
import { deleteMission, exportMissionJson, importMissionJson, listMissions, saveMission } from '../../src/store/db';
import { defaultParams } from '../../src/mission/area';
import { t } from '../../src/i18n/pt';
import type { Mission } from '../../src/mission/types';

const mk = (over: Partial<Mission> = {}): Mission => ({
  id: 'a', name: 'Teste', mode: 'area', updatedAt: 1000,
  takeoff: [-44.2, -2.55],
  polygon: [[-44.2, -2.55], [-44.19, -2.55], [-44.19, -2.54]],
  orbit: null, waypoints: [], params: defaultParams('area'), ...over,
});
const full = (): Mission => mk({
  mode: 'orbita',
  orbit: { center: [-44.2, -2.55], radiusM: 30, points: 12, extraRingAltitudesM: [60, 80] },
  waypoints: [{ pos: [-44.2, -2.55], altitudeM: 50, actions: [{ type: 'girar', value: 90 }, { type: 'foto' }] }],
});
const wrap = (o: Record<string, unknown>) => JSON.stringify({ app: 'planejador-voo', version: 1, mission: { ...full(), ...o } });

beforeEach(async () => { await clear(createStore('planejador-voo', 'missoes')); });

describe('persistência', () => {
  test('salvar → listar devolve igual, mais recente primeiro', async () => {
    const a = mk({ id: 'a', updatedAt: 1 }); const b = mk({ id: 'b', updatedAt: 2 });
    await saveMission(a); await saveMission(b);
    expect(await listMissions()).toEqual([b, a]);
  });
  test('salvar mesmo id sobrescreve; deletar remove', async () => {
    await saveMission(mk()); await saveMission(mk({ name: 'Novo' }));
    expect((await listMissions()).map((m) => m.name)).toEqual(['Novo']);
    await deleteMission('a');
    expect(await listMissions()).toEqual([]);
  });
});

describe('exportar/importar', () => {
  test('round-trip: equivalente, id novo, nome com sufixo, updatedAt novo', () => {
    const m = full();
    const json = exportMissionJson(m);
    expect(JSON.parse(json)).toMatchObject({ app: 'planejador-voo', version: 1 });
    const r = importMissionJson(json);
    if (!r.ok) throw new Error(r.error);
    expect(r.mission.id).not.toBe(m.id);
    expect(r.mission.id).toMatch(/\S/);
    expect(r.mission.name).toBe('Teste (importada)');
    expect(r.mission.updatedAt).toBeGreaterThan(m.updatedAt);
    expect({ ...r.mission, id: m.id, name: m.name, updatedAt: m.updatedAt }).toEqual(m);
  });
  test('campos extras no topo da missão são descartados', () => {
    const r = importMissionJson(wrap({ lixo: 1 }));
    if (!r.ok) throw new Error(r.error);
    expect('lixo' in r.mission).toBe(false);
  });
  test('JSON quebrado / não-objeto / app errado → erroArquivoInvalido', () => {
    for (const x of ['{quebrado', '', 'null', '42', '[]', JSON.stringify({ app: 'outro', version: 1, mission: full() }), JSON.stringify({ app: 'planejador-voo', version: 1 })]) {
      expect(importMissionJson(x)).toEqual({ ok: false, error: t.erroArquivoInvalido });
    }
  });
  test('version 99 → erroVersaoDesconhecida', () => {
    expect(importMissionJson(JSON.stringify({ app: 'planejador-voo', version: 99, mission: full() })))
      .toEqual({ ok: false, error: t.erroVersaoDesconhecida });
  });
  test.each([
    ['modo desconhecido', { mode: 'xyz' }],
    ['nome não string', { name: 5 }],
    ['param faltando', { params: { ...defaultParams('area'), speedMs: undefined } }],
    ['param NaN-like string', { params: { ...defaultParams('area'), speedMs: '5' } }],
    ['lng fora de faixa', { takeoff: [200, 0] }],
    ['lat fora de faixa', { takeoff: [0, 91] }],
    ['polígono com ponto malformado', { polygon: [[0, 0], [1], [2, 2]] }],
    ['polígono não array', { polygon: 'x' }],
    ['órbita sem raio', { orbit: { center: [0, 0], points: 8, extraRingAltitudesM: [] } }],
    ['órbita anel não numérico', { orbit: { center: [0, 0], radiusM: 10, points: 8, extraRingAltitudesM: ['a'] } }],
    ['waypoints não array', { waypoints: {} }],
    ['ação desconhecida', { waypoints: [{ pos: [0, 0], altitudeM: 50, actions: [{ type: 'explodir' }] }] }],
    ['ação com value não numérico', { waypoints: [{ pos: [0, 0], altitudeM: 50, actions: [{ type: 'girar', value: 'x' }] }] }],
    ['waypoint sem altitude', { waypoints: [{ pos: [0, 0], actions: [] }] }],
    ['takeoffAuto não booleano', { takeoffAuto: 'sim' }],
  ])('formato inválido: %s → erroArquivoInvalido', (_n, over) => {
    expect(importMissionJson(wrap(over as Record<string, unknown>))).toEqual({ ok: false, error: t.erroArquivoInvalido });
  });
  test('takeoffAuto (opcional) é preservado; ausente continua ausente', () => {
    for (const v of [true, false]) {
      const r = importMissionJson(wrap({ takeoffAuto: v }));
      if (!r.ok) throw new Error(r.error);
      expect(r.mission.takeoffAuto).toBe(v);
    }
    const r = importMissionJson(wrap({}));
    if (!r.ok) throw new Error(r.error);
    expect('takeoffAuto' in r.mission).toBe(false);
  });
  test('photoIntervalS (opcional): 2/3/5 preservado; ausente continua ausente; outro valor → arquivo inválido', () => {
    const r = importMissionJson(wrap({ params: { ...defaultParams('area'), photoIntervalS: 3 } }));
    if (!r.ok) throw new Error(r.error);
    expect(r.mission.params.photoIntervalS).toBe(3);
    const { photoIntervalS: _x, ...semIntervalo } = defaultParams('area');
    const r2 = importMissionJson(wrap({ params: semIntervalo }));
    if (!r2.ok) throw new Error(r2.error);
    expect('photoIntervalS' in r2.mission.params).toBe(false);
    expect(importMissionJson(wrap({ params: { ...defaultParams('area'), photoIntervalS: 4 } }))).toEqual({ ok: false, error: t.erroArquivoInvalido });
  });
  test('import com erro não altera o que está salvo', async () => {
    await saveMission(mk());
    const antes = await listMissions();
    importMissionJson('{quebrado'); importMissionJson(JSON.stringify({ app: 'planejador-voo', version: 99, mission: {} }));
    expect(await listMissions()).toEqual(antes);
  });
});
