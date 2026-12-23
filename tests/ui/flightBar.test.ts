// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderFlightBar, snap } from '../../src/ui/flightBar';
import { createMissionStore, newMission, syncAutoTakeoff } from '../../src/ui/state';
import { MINI5PRO } from '../../src/drone/mini5pro';
import { t } from '../../src/i18n/pt';
import { quadradoDeLado } from '../helpers/geo';
import type { LngLat, Mission } from '../../src/mission/types';

beforeEach(() => localStorage.clear());
const c: LngLat = [-44.2, -2.55];
const area = (side = 100): Mission => syncAutoTakeoff({ ...newMission('area'), polygon: quadradoDeLado(side, c) });

function setup(m: Mission = area(), deps = {}) {
  const el = document.createElement('div');
  const store = createMissionStore(m);
  renderFlightBar(el, store, deps);
  const aj = (k: string) => el.querySelector(`[data-ajuste="${k}"]`) as HTMLButtonElement;
  const editor = () => el.querySelector('.ajuste-editor') as HTMLElement;
  return { el, store, aj, editor };
}

describe('tela de voo estilo Map Pilot', () => {
  it('mostra os ajustes da área com ícone, nome e valor', () => {
    const { el, aj, store } = setup();
    const visiveis = [...el.querySelectorAll<HTMLButtonElement>('[data-ajuste]')].filter((b) => !b.hidden).map((b) => b.dataset.ajuste);
    expect(visiveis).toEqual(['tipo', 'altura', 'camera', 'rotacao', 'sobreposicao', 'velocidade', 'fotos', 'margem']);
    expect(aj('altura').querySelector('.ajuste-valor')!.textContent).toBe(`${store.get().params.altitudeM} m`);
    expect(aj('altura').querySelector('svg')).not.toBeNull();
  });

  it('tocar abre só a régua daquele ajuste; tocar de novo fecha', () => {
    const { aj, editor } = setup();
    expect(editor().hidden).toBe(true);
    aj('altura').click();
    expect(editor().hidden).toBe(false);
    expect(aj('altura').getAttribute('aria-expanded')).toBe('true');
    expect(editor().querySelectorAll('input[type="range"]')).toHaveLength(1);
    aj('sobreposicao').click();
    expect(editor().querySelectorAll('input[type="range"]')).toHaveLength(2);
    expect(aj('altura').getAttribute('aria-expanded')).toBe('false');
    aj('sobreposicao').click();
    expect(editor().hidden).toBe(true);
  });

  it('− e + mudam a altura de 1 em 1 e a régua nunca passa de 120 m', () => {
    const { aj, editor, store } = setup();
    store.update((m) => ({ ...m, params: { ...m.params, altitudeM: 119 } }));
    aj('altura').click();
    const plus = editor().querySelector('.ajuste-mais') as HTMLButtonElement;
    const minus = editor().querySelector('.ajuste-menos') as HTMLButtonElement;
    plus.click();
    expect(store.get().params.altitudeM).toBe(120);
    plus.click();
    expect(store.get().params.altitudeM).toBe(MINI5PRO.maxAltitudeM);
    minus.click();
    expect(store.get().params.altitudeM).toBe(119);
    expect(editor().querySelector('.ajuste-frase')!.textContent).toContain('119 m');
    expect(editor().querySelector('.ajuste-frase')!.textContent).toContain('cm/px');
  });

  it('régua da velocidade: passo de 0,1 sem sujeira e no máximo 10 m/s', () => {
    const { aj, editor, store } = setup();
    aj('velocidade').click();
    const range = editor().querySelector('input[type="range"]') as HTMLInputElement;
    range.value = '3.3000001';
    range.dispatchEvent(new Event('input'));
    expect(store.get().params.speedMs).toBe(3.3);
    range.value = '99';
    range.dispatchEvent(new Event('input'));
    expect(store.get().params.speedMs).toBeLessThanOrEqual(MINI5PRO.missionMaxSpeedMs);
    expect(snap(0.30000000000000004, { min: 0, max: 1, step: 0.1 })).toBe(0.3);
  });

  it('velocidade alta demais para as fotos: aviso na própria régua', () => {
    const { aj, editor, store } = setup(area(200));
    store.update((m) => ({ ...m, params: { ...m.params, altitudeM: 30, speedMs: 10, photoIntervalS: 5 } }));
    aj('velocidade').click();
    const warn = editor().querySelector('.ajuste-aviso') as HTMLElement;
    expect(warn.hidden).toBe(false);
    expect(warn.textContent).not.toBe('');
  });

  it('Tipo abre os 4 tipos; trocar para Órbita esconde os ajustes de área e mostra Raio/Pontos', () => {
    const { el, aj, editor, store } = setup();
    aj('rotacao').click();
    aj('tipo').click();
    const orb = editor().querySelector('[data-mode="orbita"]') as HTMLButtonElement;
    expect(editor().querySelectorAll('[data-mode]')).toHaveLength(4);
    orb.click();
    expect(store.get().mode).toBe('orbita');
    expect(aj('rotacao').hidden).toBe(true);
    expect(aj('raio').hidden).toBe(false);
    expect(orb.getAttribute('aria-pressed')).toBe('true');
    // sem centro: régua do raio desligada e o texto pede para marcar o centro
    aj('raio').click();
    expect((editor().querySelector('input[type="range"]') as HTMLInputElement).disabled).toBe(true);
    expect(editor().textContent).toContain(t.ajSemCentro);
    expect(el.querySelector('.resumo-dica')!.textContent).toBe(t.dicaOrbitaSemCentro);
  });

  it('régua aberta de um ajuste que some no novo tipo é fechada', () => {
    const { aj, editor, store } = setup();
    aj('margem').click();
    store.update((m) => ({ ...m, mode: 'waypoints' }));
    expect(editor().hidden).toBe(true);
  });

  it('valor fora da régua: − e + só andam na direção do botão, sem pular', () => {
    const { aj, editor, store } = setup();
    store.update((m) => ({ ...m, params: { ...m.params, sideOverlapPct: 30 } }));
    aj('sobreposicao').click();
    const minus = editor().querySelectorAll<HTMLButtonElement>('.ajuste-menos')[1];
    const plus = editor().querySelectorAll<HTMLButtonElement>('.ajuste-mais')[1];
    minus.click();
    expect(store.get().params.sideOverlapPct).toBe(30); // já abaixo do mínimo: − não faz nada
    plus.click();
    expect(store.get().params.sideOverlapPct).toBe(31); // + sobe 1, não pula para 50
  });

  it('rota inválida com a geometria pronta: mostra o erro em vermelho', () => {
    const { el, store } = setup(area());
    store.update((m) => ({ ...m, params: { ...m.params, speedMs: 12 } }));
    const err = el.querySelector('.resumo-erro');
    expect(err).not.toBeNull();
    expect(err!.getAttribute('role')).toBe('alert');
  });

  it('intervalo de fotos 2/3/5 s', () => {
    const { aj, editor, store } = setup();
    aj('fotos').click();
    (editor().querySelector('[data-intervalo="5"]') as HTMLButtonElement).click();
    expect(store.get().params.photoIntervalS).toBe(5);
    expect(aj('fotos').querySelector('.ajuste-valor')!.textContent).toBe('5 s');
  });

  it('faixa de baixo: sem área pede para desenhar; com área mostra tempo, baterias, fotos e avisos', () => {
    const { el, store } = setup({ ...newMission('area') });
    expect(el.querySelector('.resumo-dica')!.textContent).toBe(t.dicaArea);
    store.update((m) => syncAutoTakeoff({ ...m, polygon: quadradoDeLado(100, c) }));
    expect(el.querySelector('[data-resumo="tempo"]')!.textContent).toContain('min');
    expect(el.querySelector('[data-resumo="fotos"]')!.textContent).toContain('fotos');
    // altura sobre o chão ainda não conferida: nunca "sem avisos"
    const av = el.querySelector('[data-action="avisos"]') as HTMLElement;
    expect(av.textContent).toContain(t.barraTerrenoPendente);
    expect(av.textContent).not.toContain(t.barraSemAvisos);
    expect(av.classList.contains('pendente')).toBe(true);
  });

  it('acima de 120 m conta como aviso', () => {
    const { el, store } = setup(area(600));
    store.update((m) => ({ ...m, params: { ...m.params, altitudeM: 150 } }));
    expect(el.querySelector('[data-action="avisos"]')!.textContent).toBe(`⚠ ${t.barraAvisos(1)}`);
  });

  it('Salvar grava a missão aberta e confirma', async () => {
    const save = vi.fn(async () => {});
    const { el, store } = setup(area(), { save });
    (el.querySelector('[data-action="salvar-missao"]') as HTMLButtonElement).click();
    expect(save).toHaveBeenCalledWith(store.get());
    await vi.waitFor(() => expect(el.querySelector('.resumo-msg')!.textContent).toBe(t.barraSalvo));
  });

  it('Salvar com erro avisa', async () => {
    const { el } = setup(area(), { save: async () => Promise.reject(new Error('x')) });
    (el.querySelector('[data-action="salvar-missao"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(el.querySelector('.resumo-msg')!.textContent).toBe(t.barraErroSalvar));
  });

  it('Compartilhar: KMZ vai para a conferência; missão vai para o compartilhar', () => {
    const onShareKmz = vi.fn();
    const shareMission = vi.fn(async () => {});
    const { el, store } = setup(area(), { onShareKmz, shareMission });
    const menu = el.querySelector('.compartilhar-menu') as HTMLElement;
    const share = el.querySelector('[data-action="compartilhar"]') as HTMLButtonElement;
    expect(menu.hidden).toBe(true);
    share.click();
    expect(menu.hidden).toBe(false);
    // menu aberto fica por cima da Prévia 3D
    expect(el.querySelector('.barra-resumo')!.classList.contains('menu-aberto')).toBe(true);
    (el.querySelector('[data-action="compartilhar-kmz"]') as HTMLButtonElement).click();
    expect(onShareKmz).toHaveBeenCalledTimes(1);
    expect(menu.hidden).toBe(true);
    share.click();
    (el.querySelector('[data-action="compartilhar-missao"]') as HTMLButtonElement).click();
    expect(shareMission).toHaveBeenCalledWith(store.get());
    expect(el.querySelector('.barra-resumo')!.classList.contains('menu-aberto')).toBe(false);
  });

  it('tocar fora fecha o menu Compartilhar', () => {
    const el = document.createElement('div');
    document.body.append(el);
    renderFlightBar(el, createMissionStore(area()), {});
    (el.querySelector('[data-action="compartilhar"]') as HTMLButtonElement).click();
    const menu = el.querySelector('.compartilhar-menu') as HTMLElement;
    expect(menu.hidden).toBe(false);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menu.hidden).toBe(true);
    el.remove();
  });

  it('Ajustes, Assistente e Avisos abrem o painel completo; Redesenhar apaga a área', () => {
    const openMore = vi.fn();
    const confirm = vi.fn(() => false);
    const { el, store } = setup(area(), { openMore, confirm });
    (el.querySelector('[data-action="mais"]') as HTMLButtonElement).click();
    (el.querySelector('[data-action="assistente"]') as HTMLButtonElement).click();
    (el.querySelector('[data-action="avisos"]') as HTMLButtonElement).click();
    expect(openMore.mock.calls.map((x) => x[0])).toEqual(['parametros', 'parametros', 'numeros']);
    const redraw = el.querySelector('[data-action="redesenhar-barra"]') as HTMLButtonElement;
    redraw.click();
    expect(confirm).toHaveBeenCalledWith(t.barraConfirmaRedesenhar);
    expect(store.get().polygon).not.toBeNull(); // cancelou: nada apagado
    confirm.mockReturnValue(true);
    redraw.click();
    expect(store.get().polygon).toBeNull();
    expect((el.querySelector('[data-action="redesenhar-barra"]') as HTMLElement).hidden).toBe(true);
  });
});
