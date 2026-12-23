// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderModePanel } from '../../src/ui/modePanel';
import { createMissionStore, newMission } from '../../src/ui/state';
import { t } from '../../src/i18n/pt';
import type { LngLat } from '../../src/mission/types';

const setup = () => {
  const el = document.createElement('div');
  const store = createMissionStore(newMission('area'));
  renderModePanel(el, store);
  const btn = (mode: string) => el.querySelector(`button[data-mode="${mode}"]`) as HTMLButtonElement;
  return { el, store, btn };
};

describe('painel de modo', () => {
  it('4 botões grandes em pt, o atual marcado', () => {
    const { el, btn } = setup();
    expect([...el.querySelectorAll('button')].map((b) => b.textContent)).toEqual([t.modoArea, t.modoGradeDupla, t.modoOrbita, t.modoWaypoints]);
    expect(btn('area').getAttribute('aria-pressed')).toBe('true');
    expect(btn('orbita').getAttribute('aria-pressed')).toBe('false');
  });

  it('trocar para Grade dupla aplica câmera −60° e mantém a área e os outros parâmetros', () => {
    const { store, btn } = setup();
    const poly: LngLat[] = [[0, 0], [0, 0.001], [0.001, 0.001]];
    store.update((m) => ({ ...m, polygon: poly, params: { ...m.params, altitudeM: 70 } }));
    btn('gradeDupla').click();
    const m = store.get();
    expect(m.mode).toBe('gradeDupla');
    expect(m.params.gimbalPitchDeg).toBe(-60);
    expect(m.params.altitudeM).toBe(70);
    expect(m.polygon).toEqual(poly);
    expect(btn('gradeDupla').getAttribute('aria-pressed')).toBe('true');
    btn('area').click();
    expect(store.get().params.gimbalPitchDeg).toBe(-90);
    btn('orbita').click();
    expect(store.get().params.gimbalPitchDeg).toBe(-30);
    expect(store.get().polygon).toEqual(poly);
  });

  it('tocar no modo atual não muda nada', () => {
    const { store, btn } = setup();
    store.update((m) => ({ ...m, params: { ...m.params, gimbalPitchDeg: -45 } }));
    const before = store.get();
    btn('area').click();
    expect(store.get()).toBe(before);
  });

  it('acompanha a missão aberta por fora', () => {
    const { store, btn } = setup();
    store.replace(newMission('waypoints'));
    expect(btn('waypoints').getAttribute('aria-pressed')).toBe('true');
    expect(btn('area').getAttribute('aria-pressed')).toBe('false');
  });
  it('trocar de modo move a decolagem automática', () => {
    const { store, btn } = setup();
    store.update((m) => ({ ...m, polygon: [[0, 0], [0, 0.001], [0.001, 0.001]] }));
    expect(store.get().takeoff).toEqual([0, 0]);
    btn('waypoints').click();
    expect(store.get().takeoff).toBeNull();
  });

  it('entrar em Área/Grade dupla com velocidade acima do limite das fotos → velocidade padrão (4,0) e fotos a cada 2 s', () => {
    const el = document.createElement('div');
    const base = newMission('orbita');
    const store = createMissionStore({ ...base, params: { ...base.params, altitudeM: 48, frontOverlapPct: 83, speedMs: 8 } });
    renderModePanel(el, store);
    (el.querySelector('button[data-mode="area"]') as HTMLButtonElement).click();
    expect(store.get().params.speedMs).toBe(4);
    expect(store.get().params.photoIntervalS).toBe(2);
  });
  it('dentro do limite a velocidade não muda; intervalo escolhido é mantido; sair da área não mexe', () => {
    const el = document.createElement('div');
    const base = newMission('orbita');
    const store = createMissionStore({ ...base, params: { ...base.params, altitudeM: 48, frontOverlapPct: 83, speedMs: 3, photoIntervalS: undefined } });
    renderModePanel(el, store);
    const btn = (m: string) => el.querySelector(`button[data-mode="${m}"]`) as HTMLButtonElement;
    btn('gradeDupla').click();
    expect(store.get().params.speedMs).toBe(3);
    expect(store.get().params.photoIntervalS).toBe(2);
    store.update((m) => ({ ...m, params: { ...m.params, photoIntervalS: 5, speedMs: 1.5 } }));
    btn('waypoints').click();
    btn('area').click(); // 1,5 ≤ 8,16 / 5
    expect(store.get().params.speedMs).toBe(1.5);
    expect(store.get().params.photoIntervalS).toBe(5);
    store.update((m) => ({ ...m, params: { ...m.params, speedMs: 9 } }));
    btn('orbita').click();
    expect(store.get().params.speedMs).toBe(9);
    btn('gradeDupla').click(); // 9 > 8,16 / 5 = 1,632 → o padrão (4,0) ainda passaria do limite: usa 1,6
    expect(store.get().params.speedMs).toBe(1.6);
    expect(store.get().params.photoIntervalS).toBe(5);
  });
});
