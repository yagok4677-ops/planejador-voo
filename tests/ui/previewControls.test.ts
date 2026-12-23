// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPreviewControls, type PreviewBackend } from '../../src/ui/previewControls';
import { createMissionStore, newMission, type MissionStore } from '../../src/ui/state';
import { t } from '../../src/i18n/pt';
import { setBatteryMinutes } from '../../src/ui/settings';
import { createGroundCheck, groundSignature, groundStatus, type GroundCheck } from '../../src/ui/groundCheck';
import { deriveView } from '../../src/ui/derive';
import type { LngLat, Mission } from '../../src/mission/types';

const a: LngLat = [-44.2, -2.55];
const b: LngLat = [-44.199, -2.55];
const mission = (): Mission => ({
  ...newMission('waypoints'),
  takeoff: a,
  takeoffAuto: false,
  waypoints: [
    { pos: a, altitudeM: 48, actions: [] },
    { pos: b, altitudeM: 48, actions: [] },
  ],
});

function fakeBackend(over: Partial<Record<keyof PreviewBackend, unknown>> = {}) {
  let idle: (() => void) | null = null;
  let key = 'k1';
  const base = {
    show: vi.fn((..._args: unknown[]): ReturnType<PreviewBackend['show']> => ({ durationSec: 250, warnings: [], terrainKey: key })),
    terrainKey: vi.fn(() => key),
    hide: vi.fn(),
    repaint: vi.fn(),
    setTopView: vi.fn(),
    onIdle: vi.fn((cb: () => void) => {
      idle = cb;
      return () => {
        idle = null;
      };
    }),
  };
  const be = { ...base, ...over } as typeof base;
  return { be, fireIdle: () => idle?.(), setKey: (k: string) => (key = k), hasIdle: () => idle !== null };
}

function setup(backend: PreviewBackend | null, m: Mission = mission(), groundCheck?: GroundCheck) {
  const el = document.createElement('div');
  const store = createMissionStore(m);
  renderPreviewControls(el, store, { getBackend: () => backend, now: () => Date.now(), groundCheck });
  const q = <T extends HTMLElement>(sel: string) => el.querySelector(sel) as T;
  const toggle = q<HTMLButtonElement>('button.previa-toggle');
  const play = q<HTMLButtonElement>('[data-acao="play"]');
  const vista = q<HTMLButtonElement>('[data-acao="vista"]');
  const tempo = q<HTMLElement>('.previa-tempo');
  const erro = q<HTMLElement>('.previa-erro');
  const painel = q<HTMLElement>('.previa-painel');
  const controles = q<HTMLElement>('.previa-controles');
  const speed = (n: number) => q<HTMLButtonElement>(`[data-velocidade="${n}"]`);
  return { el, store, toggle, play, vista, tempo, erro, painel, controles, speed };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('controles da prévia 3D', () => {
  it('desligada: só o botão "Prévia 3D"; ligar mostra a rota em 3D (vista inclinada) e o tempo', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    expect(u.toggle.textContent).toBe(t.botaoPrevia3d);
    expect(u.toggle.getAttribute('aria-pressed')).toBe('false');
    expect(u.painel.hidden).toBe(true);
    u.toggle.click();
    expect(u.toggle.getAttribute('aria-pressed')).toBe('true');
    expect(u.painel.hidden).toBe(false);
    expect(be.show).toHaveBeenCalledTimes(1);
    const [parts, takeoff, playback] = be.show.mock.calls[0] as unknown as [unknown[], LngLat, { speedMs: number }];
    expect(parts).toHaveLength(1);
    expect(takeoff).toEqual(a);
    expect(playback.speedMs).toBe(5);
    expect(be.setTopView).toHaveBeenLastCalledWith(false);
    expect(u.vista.textContent).toBe(t.verDeCima);
    expect(u.tempo.textContent).toBe('0:00 / 4:10');
    expect(u.play.textContent).toBe(t.botaoPlay);
    expect(u.erro.hidden).toBe(true);
  });

  it('Play/Pausa e velocidades 1× 2× 5× 10× (aria-pressed); tempo avança × velocidade', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    u.toggle.click();
    expect([1, 2, 5, 10].map((n) => u.speed(n).textContent)).toEqual(['1×', '2×', '5×', '10×']);
    expect(u.speed(1).getAttribute('aria-pressed')).toBe('true');
    u.play.click();
    expect(u.play.textContent).toBe(t.botaoPausa);
    vi.advanceTimersByTime(2000);
    expect(u.tempo.textContent).toBe('0:02 / 4:10');
    u.speed(10).click();
    expect(u.speed(10).getAttribute('aria-pressed')).toBe('true');
    expect(u.speed(1).getAttribute('aria-pressed')).toBe('false');
    vi.advanceTimersByTime(8000);
    expect(u.tempo.textContent).toBe('1:22 / 4:10');
    u.play.click();
    expect(u.play.textContent).toBe(t.botaoPlay);
    vi.advanceTimersByTime(5000);
    expect(u.tempo.textContent).toBe('1:22 / 4:10');
    expect(be.repaint).toHaveBeenCalled();
  });

  it('chega ao fim: volta a "Play"; Play recomeça do zero', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    u.toggle.click();
    u.speed(10).click();
    u.play.click();
    vi.advanceTimersByTime(30_000);
    expect(u.tempo.textContent).toBe('4:10 / 4:10');
    expect(u.play.textContent).toBe(t.botaoPlay);
    u.play.click();
    expect(u.tempo.textContent).toBe('0:00 / 4:10');
    expect(u.play.textContent).toBe(t.botaoPausa);
  });

  it('"Ver de cima" ↔ "Ver em 3D"', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    u.toggle.click();
    u.vista.click();
    expect(be.setTopView).toHaveBeenLastCalledWith(true);
    expect(u.vista.textContent).toBe(t.verEm3d);
    u.vista.click();
    expect(be.setTopView).toHaveBeenLastCalledWith(false);
    expect(u.vista.textContent).toBe(t.verDeCima);
  });

  it('desligar esconde o 3D e zera o tempo', () => {
    const f = fakeBackend();
    const u = setup(f.be);
    u.toggle.click();
    u.play.click();
    vi.advanceTimersByTime(3000);
    u.toggle.click();
    expect(f.be.hide).toHaveBeenCalled();
    expect(u.painel.hidden).toBe(true);
    expect(f.hasIdle()).toBe(false);
    u.toggle.click();
    expect(u.tempo.textContent).toBe('0:00 / 4:10');
    expect(u.play.textContent).toBe(t.botaoPlay);
  });

  it('avisos em vermelho acima dos controles, numa lista role=status (sem role=alert por item)', () => {
    const { be } = fakeBackend({
      show: vi.fn(() => ({
        durationSec: 10,
        terrainKey: 'x',
        warnings: [{ kind: 'abaixoMin' as const, part: 1, index: 11, aglM: 8, altitudeM: 48 }, { kind: 'semRelevo' as const }],
      })),
    });
    const u = setup(be);
    u.toggle.click();
    const box = u.el.querySelector('.previa-avisos') as HTMLElement;
    expect(box.getAttribute('role')).toBe('status');
    const items = [...box.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['Parte 2, ponto 12: só 8 m acima do terreno', t.avisoSemRelevo]);
    expect(box.querySelector('[role="alert"]')).toBeNull();
    // avisos vêm antes dos controles
    expect(box.compareDocumentPosition(u.controles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('missão mudou com a prévia ligada: zera o tempo já e reconstrói após 300 ms (uma vez só)', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    u.toggle.click();
    u.play.click();
    vi.advanceTimersByTime(3000);
    u.store.update((m) => ({ ...m, params: { ...m.params, speedMs: 7 } }));
    expect(u.tempo.textContent).toBe('0:00 / 4:10');
    expect(u.play.textContent).toBe(t.botaoPlay);
    vi.advanceTimersByTime(100);
    u.store.update((m) => ({ ...m, params: { ...m.params, speedMs: 8 } }));
    vi.advanceTimersByTime(299);
    expect(be.show).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(be.show).toHaveBeenCalledTimes(2);
    expect((be.show.mock.calls[1] as unknown as [unknown, unknown, { speedMs: number }])[2].speedMs).toBe(8);
  });

  it('missão mudou com a prévia desligada: nada é reconstruído', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    u.store.update((m) => ({ ...m, name: 'x' }));
    vi.advanceTimersByTime(1000);
    expect(be.show).not.toHaveBeenCalled();
  });

  it('rota inválida: esconde o 3D e mostra o erro nos controles', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    u.toggle.click();
    u.store.update((m) => ({ ...m, waypoints: m.waypoints.slice(0, 1) }));
    vi.advanceTimersByTime(300);
    expect(be.hide).toHaveBeenCalled();
    expect(u.erro.hidden).toBe(false);
    expect(u.erro.textContent).toBe(t.erroSemPontos);
    expect(u.controles.hidden).toBe(true);
    expect(u.el.querySelectorAll('.previa-avisos li')).toHaveLength(0);
    // voltou a ser válida
    u.store.update((m) => ({ ...m, waypoints: [...m.waypoints, { pos: b, altitudeM: 48, actions: [] }] }));
    vi.advanceTimersByTime(300);
    expect(u.erro.hidden).toBe(true);
    expect(u.controles.hidden).toBe(false);
  });

  it('sem mapa (sem token): mostra mensagem em pt', () => {
    const u = setup(null);
    u.toggle.click();
    expect(u.erro.hidden).toBe(false);
    expect(u.erro.textContent).toBe(t.previaSemMapa);
    expect(u.controles.hidden).toBe(true);
  });

  it('sem decolagem: mostra mensagem e não desenha', () => {
    // o store sempre põe a decolagem automática; aqui um store mínimo simula uma missão sem decolagem
    const { be } = fakeBackend();
    const m = { ...mission(), takeoff: null, takeoffAuto: false };
    const el = document.createElement('div');
    const store: MissionStore = { get: () => m, update: () => {}, replace: () => {}, onMissionChange: () => () => {} };
    renderPreviewControls(el, store, { getBackend: () => be, now: () => Date.now() });
    (el.querySelector('button.previa-toggle') as HTMLButtonElement).click();
    expect(be.show).not.toHaveBeenCalled();
    expect((el.querySelector('.previa-erro') as HTMLElement).textContent).toBe(t.previaSemDecolagem);
  });

  it('relevo carregou depois (mapa parado): redesenha sem zerar o tempo só se as cotas mudaram', () => {
    const f = fakeBackend();
    const u = setup(f.be);
    u.toggle.click();
    u.play.click();
    vi.advanceTimersByTime(2000);
    u.play.click();
    f.fireIdle();
    expect(f.be.show).toHaveBeenCalledTimes(1);
    f.setKey('k2');
    f.fireIdle();
    expect(f.be.show).toHaveBeenCalledTimes(2);
    expect(u.tempo.textContent).toBe('0:02 / 4:10');
  });

  it('nota: ida e volta da decolagem incluídas (só quando a prévia está desenhada)', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    u.toggle.click();
    const nota = u.el.querySelector('.previa-nota') as HTMLElement;
    expect(nota.textContent).toBe(t.notaIdaVolta);
    expect(nota.textContent).toBe('Ida e volta da decolagem incluídas (modelo: subida vertical e voo reto)');
    expect(nota.hidden).toBe(false);
    u.store.update((m) => ({ ...m, waypoints: m.waypoints.slice(0, 1) }));
    vi.advanceTimersByTime(300);
    expect(nota.hidden).toBe(true);
  });

  it('mapa recusou a camada 3D: mostra o erro em vez de esperar para sempre', () => {
    const { be } = fakeBackend({
      show: vi.fn(() => ({ durationSec: 10, warnings: [], terrainKey: 'x', error: t.erroPrevia3d })),
    });
    const u = setup(be);
    u.toggle.click();
    expect(u.erro.hidden).toBe(false);
    expect(u.erro.textContent).toBe(t.erroPrevia3d);
    expect(u.controles.hidden).toBe(true);
  });
  it('tempo de bateria mudou em Configurações com a prévia ligada: reconstrói', () => {
    const { be } = fakeBackend();
    const u = setup(be);
    u.toggle.click();
    expect(be.show).toHaveBeenCalledTimes(1);
    setBatteryMinutes(10);
    vi.advanceTimersByTime(300);
    expect(be.show).toHaveBeenCalledTimes(2);
    localStorage.clear();
  });
  it('publica os avisos da prévia para o painel de números (assinatura da rota atual)', () => {
    const gc = createGroundCheck();
    const { be } = fakeBackend({
      show: vi.fn(() => ({ durationSec: 10, terrainKey: 'x', warnings: [{ kind: 'semRelevo' as const }] })),
    });
    const u = setup(be, mission(), gc);
    const sig = () => {
      const v = deriveView(u.store.get());
      if (!v.ok) throw new Error(v.error);
      return groundSignature(v.parts, u.store.get().takeoff);
    };
    expect(gc.get()).toBeNull();
    u.toggle.click();
    expect(groundStatus(gc.get(), sig())).toEqual({ kind: 'avisos', n: 1 });
  });
  it('camada recusada: não publica conferência', () => {
    const gc = createGroundCheck();
    const { be } = fakeBackend({ show: vi.fn(() => ({ durationSec: 10, warnings: [], terrainKey: 'x', error: t.erroPrevia3d })) });
    const u = setup(be, mission(), gc);
    u.toggle.click();
    expect(gc.get()).toBeNull();
  });
  it('camada falhou mais tarde (estilo terminou de carregar depois): erro aparece nos controles', () => {
    const gc = createGroundCheck();
    const f = fakeBackend();
    const u = setup(f.be, mission(), gc);
    u.toggle.click();
    expect(gc.get()).not.toBeNull();
    const lateError = (f.be.show.mock.calls[0] as unknown[])[3] as (text: string) => void;
    expect(typeof lateError).toBe('function');
    lateError(t.erroPrevia3d);
    expect(u.erro.hidden).toBe(false);
    expect(u.erro.textContent).toBe(t.erroPrevia3d);
    expect(u.controles.hidden).toBe(true);
    expect(f.be.hide).toHaveBeenCalled();
    expect(gc.get()).toBeNull(); // sem desenho, a conferência não vale
  });
  it('erro tardio de um desenho antigo (já substituído) é ignorado', () => {
    const f = fakeBackend();
    const u = setup(f.be);
    u.toggle.click();
    const stale = (f.be.show.mock.calls[0] as unknown[])[3] as (text: string) => void;
    u.store.update((m) => ({ ...m, params: { ...m.params, speedMs: 7 } }));
    vi.advanceTimersByTime(300);
    expect(f.be.show).toHaveBeenCalledTimes(2);
    stale(t.erroPrevia3d);
    expect(u.erro.hidden).toBe(true);
    expect(u.controles.hidden).toBe(false);
  });
  it('rota inválida depois de conferida: a conferência volta a "não conferida"', () => {
    const gc = createGroundCheck();
    const f = fakeBackend();
    const u = setup(f.be, mission(), gc);
    u.toggle.click();
    expect(gc.get()).not.toBeNull();
    // rota inválida (velocidade acima de 10)
    u.store.update((m) => ({ ...m, params: { ...m.params, speedMs: 12 } }));
    vi.advanceTimersByTime(300);
    expect(gc.get()).toBeNull();
    // volta a valer
    u.store.update((m) => ({ ...m, params: { ...m.params, speedMs: 5 } }));
    vi.advanceTimersByTime(300);
    expect(gc.get()).not.toBeNull();
  });
  it('mapa sumiu (backend null) ao redesenhar: conferência limpa', () => {
    const gc = createGroundCheck();
    const f = fakeBackend();
    let be: PreviewBackend | null = f.be;
    const el = document.createElement('div');
    const store = createMissionStore(mission());
    renderPreviewControls(el, store, { getBackend: () => be, now: () => Date.now(), groundCheck: gc });
    (el.querySelector('button.previa-toggle') as HTMLButtonElement).click();
    expect(gc.get()).not.toBeNull();
    be = null;
    store.update((m) => ({ ...m, params: { ...m.params, speedMs: 6 } }));
    vi.advanceTimersByTime(300);
    expect(gc.get()).toBeNull();
  });
  it('passa a velocidade vertical (climbMs) dos limites para a prévia', () => {
    const f = fakeBackend();
    const el = document.createElement('div');
    const store = createMissionStore(mission());
    renderPreviewControls(el, store, { getBackend: () => f.be, now: () => Date.now(), getLimits: () => ({ batteryMinutes: 20, maxWaypoints: 200, climbMs: 1.5 }) });
    (el.querySelector('button.previa-toggle') as HTMLButtonElement).click();
    const playback = (f.be.show.mock.calls[0] as unknown[])[2] as { climbMs: number };
    expect(playback.climbMs).toBe(1.5);
  });
});
