// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { setBatteryMinutes } from '../../src/ui/settings';
import { createGroundCheck, groundSignature, type GroundCheck } from '../../src/ui/groundCheck';
import { MINI5PRO } from '../../src/drone/mini5pro';
import { renderStatsPanel } from '../../src/ui/statsPanel';
import { createMissionStore, newMission, syncAutoTakeoff } from '../../src/ui/state';
import { deriveView } from '../../src/ui/derive';
import { buildArea } from '../../src/mission/area';
import { missionStats } from '../../src/mission/stats';
import { t } from '../../src/i18n/pt';
import { fmtLength } from '../../src/ui/format';
import { quadradoDeLado } from '../helpers/geo';
import type { LngLat, Mission } from '../../src/mission/types';

const c: LngLat = [-44.2, -2.55];
/** Já com a decolagem automática aplicada (como o store faz). */
const area = (sideM: number): Mission => syncAutoTakeoff({ ...newMission('area'), polygon: quadradoDeLado(sideM, c) });
const setup = (m: Mission, groundCheck?: GroundCheck) => {
  const el = document.createElement('div');
  const store = createMissionStore(m);
  renderStatsPanel(el, store, { groundCheck });
  const stat = (k: string) => (el.querySelector(`[data-stat="${k}"]`) as HTMLElement | null)?.textContent ?? null;
  return { el, store, stat };
};

beforeEach(() => localStorage.clear());

describe('painel de números', () => {
  it('quadrado de 100 m: números batem com a Tarefa 5 (formato pt-BR)', () => {
    const m = area(100);
    const { stat, el } = setup(m);
    const r = buildArea(m.polygon!, m.params);
    if (!r.ok) throw new Error(r.error);
    const s = missionStats(r.path, m.params, m.polygon, m.takeoff);
    const nf = (d: number) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
    expect(stat('gsd')).toBe(`${nf(2).format(s.gsdCm)} cm/px`);
    expect(stat('gsd')).toMatch(/^\d+,\d\d cm\/px$/);
    expect(stat('comprimento')).toBe(`${nf(0).format(s.lengthM)} m`);
    expect(s.lengthM).toBeGreaterThan(500);
    expect(s.lengthM).toBeLessThan(900);
    expect(stat('fotos')).toBe(String(s.photos));
    expect(stat('tempo')).toBe(`${nf(1).format(s.minutes)} min`);
    expect(stat('baterias')).toBe('1');
    expect(stat('area')).toMatch(/^(9\.9\d\d m²|1,00 ha)$/);
    expect(el.textContent).toContain(t.statGsd);
    expect(el.querySelector('.partes')).toBeNull();
    expect(el.querySelector('.erro')).toBeNull();
  });

  it('área de 25.000 m² mostra "2,50 ha"', () => {
    const { stat } = setup(area(Math.sqrt(25_000)));
    expect(stat('area')).toBe('2,50 ha');
  });

  it('erro de montagem aparece no lugar dos números, em vermelho', () => {
    const { el, stat, store } = setup(newMission('area'));
    const err = el.querySelector('.erro') as HTMLElement;
    expect(err.textContent).toBe(t.erroSemPoligono);
    expect(err.getAttribute('role')).toBe('alert');
    expect(stat('gsd')).toBeNull();
    store.update((m) => ({ ...m, polygon: quadradoDeLado(100, c) }));
    expect(el.querySelector('.erro')).toBeNull();
    expect(stat('gsd')).not.toBeNull();
  });

  it('missão dividida: baterias = partes e lista "Parte X de N" com minutos', () => {
    const m = area(1000);
    const v = deriveView(m);
    if (!v.ok) throw new Error(v.error);
    const { el, stat } = setup(m);
    const n = v.parts.length;
    expect(n).toBeGreaterThan(1);
    expect(stat('baterias')).toBe(String(n));
    const items = [...el.querySelectorAll('.partes li')].map((li) => li.textContent);
    expect(items).toHaveLength(n);
    const nf1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    expect(items[0]).toBe(t.parteXdeN(1, n, nf1.format(v.partMinutes[0])));
    expect(items[n - 1]).toContain(`Parte ${n} de ${n}`);
  });

  it('parte acima da bateria aparece em vermelho com aviso', () => {
    // dois waypoints a ~13 km: um trecho sozinho passa de 20 min a 10 m/s
    const m: Mission = syncAutoTakeoff({
      ...newMission('waypoints'),
      params: { ...newMission('waypoints').params, speedMs: 10 },
      waypoints: [
        { pos: c, altitudeM: 50, actions: [] },
        { pos: [c[0] + 0.12, c[1]], altitudeM: 50, actions: [] },
      ],
    });
    const v = deriveView(m);
    if (!v.ok) throw new Error(v.error);
    expect(v.budgetWarnings).toHaveLength(1);
    const { el } = setup(m);
    const w = el.querySelector('.aviso-bateria') as HTMLElement;
    expect(w.textContent).toContain(t.avisoParteExcedeBateria(1, v.budgetWarnings[0].minutes));
  });
  it('decolagem longe (> 500 m) aparece em vermelho com a distância', () => {
    const m = { ...area(100), takeoff: [c[0], c[1] + 0.01] as LngLat, takeoffAuto: false };
    const v = deriveView(m);
    if (!v.ok || v.takeoffFarM === null) throw new Error('esperava aviso');
    const { el } = setup(m);
    const w = el.querySelector('.aviso-decolagem') as HTMLElement;
    expect(w.textContent).toBe(t.avisoDecolagemLonge(fmtLength(v.takeoffFarM)));
    const { el: el2 } = setup(area(100));
    expect(el2.querySelector('.aviso-decolagem')).toBeNull();
  });
  it('usa o tempo de bateria das Configurações e atualiza quando ele muda', () => {
    const m = area(1000);
    const { stat } = setup(m);
    const v20 = deriveView(m);
    const v10 = deriveView(m, { ...MINI5PRO, batteryMinutes: 10 });
    if (!v20.ok || !v10.ok) throw new Error('falhou');
    expect(stat('baterias')).toBe(String(v20.parts.length));
    setBatteryMinutes(10);
    expect(stat('baterias')).toBe(String(v10.parts.length));
  });
  it('altura sobre o terreno: "não conferida" até a prévia 3D rodar; depois OK ou N avisos; volta a "não conferida" se a rota mudar', () => {
    const gc = createGroundCheck();
    const m = { ...area(100), takeoff: c, takeoffAuto: false };
    const { stat, store, el } = setup(m, gc);
    const dd = () => el.querySelector('[data-stat="terreno"]') as HTMLElement;
    expect(el.textContent).toContain(t.statTerreno);
    expect(t.statTerreno).toBe('Altura sobre o terreno');
    expect(stat('terreno')).toBe(t.terrenoNaoConferida);
    expect(t.terrenoNaoConferida).toBe('não conferida — abra a Prévia 3D');
    expect(dd().classList.contains('pendente')).toBe(true);
    const v = deriveView(store.get());
    if (!v.ok) throw new Error(v.error);
    gc.publish(groundSignature(v.parts, store.get().takeoff), 0);
    expect(stat('terreno')).toBe(t.terrenoOk);
    expect(dd().classList.contains('ok')).toBe(true);
    gc.publish(groundSignature(v.parts, store.get().takeoff), 2);
    expect(stat('terreno')).toBe(t.terrenoAvisos(2));
    expect(t.terrenoAvisos(2)).toBe('2 avisos — veja a Prévia 3D');
    expect(t.terrenoAvisos(1)).toBe('1 aviso — veja a Prévia 3D');
    expect(dd().classList.contains('perigo')).toBe(true);
    store.update((x) => ({ ...x, params: { ...x.params, altitudeM: 60 } }));
    expect(stat('terreno')).toBe(t.terrenoNaoConferida);
  });
  it('sem estado da prévia (dependência ausente) → "não conferida"', () => {
    const { stat } = setup(area(100));
    expect(stat('terreno')).toBe(t.terrenoNaoConferida);
  });
  it('fotos rápidas demais (área): aviso, sem bloquear; velocidade menor some com o aviso; waypoints não avisa', () => {
    const a0 = area(100);
    const m = { ...a0, params: { ...a0.params, speedMs: 5 } }; // 48 m, 83% → ~8,2 m entre fotos; a 5 m/s ≈ 1,6 s (intervalo escolhido: 2 s)
    const v = deriveView(m);
    if (!v.ok || v.photoIntervalS === null) throw new Error('esperava intervalo');
    expect(v.photoIntervalS).toBeLessThan(2);
    const { el, stat, store } = setup(m);
    const w = el.querySelector('.aviso-fotos') as HTMLElement;
    const nf1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    expect(w.textContent).toBe(t.avisoIntervaloFotos(nf1.format(Math.floor(v.photoIntervalS * 10) / 10)));
    expect(t.avisoIntervaloFotos('1,6')).toBe('Fotos a cada 1,6 s — a câmera pode não acompanhar; reduza a velocidade');
    expect(stat('fotos')).not.toBeNull(); // números continuam aparecendo
    store.update((x) => ({ ...x, params: { ...x.params, speedMs: 4 } })); // ≈ 2,04 s
    expect(el.querySelector('.aviso-fotos')).toBeNull();
    const wp = setup(syncAutoTakeoff({
      ...newMission('waypoints'),
      params: { ...newMission('waypoints').params, speedMs: 10 },
      waypoints: [
        { pos: c, altitudeM: 50, actions: [{ type: 'foto' }] },
        { pos: [c[0] + 0.0001, c[1]], altitudeM: 50, actions: [{ type: 'foto' }] },
      ],
    }));
    expect(wp.el.querySelector('.aviso-fotos')).toBeNull();
  });

  it('aviso de fotos usa o intervalo escolhido (5 s) e não o mínimo de 2 s', () => {
    const m = area(100);
    const { el } = setup({ ...m, params: { ...m.params, speedMs: 2, photoIntervalS: 5 } }); // 8,16 m / 2 m/s = 4,08 s < 5 s
    expect(el.querySelector('.aviso-fotos')).not.toBeNull();
    const ok = setup({ ...m, params: { ...m.params, speedMs: 1.6, photoIntervalS: 5 } });
    expect(ok.el.querySelector('.aviso-fotos')).toBeNull();
  });
});
