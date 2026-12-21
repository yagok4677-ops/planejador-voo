// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { renderWaypointsPanel } from '../../src/ui/waypointsPanel';
import { createMissionStore, newMission, type MissionStore } from '../../src/ui/state';
import { t } from '../../src/i18n/pt';
import type { Mission } from '../../src/mission/types';

let el: HTMLElement;
let store: MissionStore;
const items = () => [...el.querySelectorAll('li.ponto')] as HTMLElement[];
const typeIn = (input: HTMLInputElement, v: string) => {
  input.value = v;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};
const btn = (scope: HTMLElement, text: string) => [...scope.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
const addAction = (li: HTMLElement, type: string) => {
  (li.querySelector('select') as HTMLSelectElement).value = type;
  btn(li, t.botaoAdicionarAcao).click();
};

beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
  const m: Mission = {
    ...newMission('waypoints'),
    waypoints: [
      { pos: [-44.2, -2.55], altitudeM: 48, actions: [] },
      { pos: [-44.199, -2.55], altitudeM: 60, actions: [{ type: 'foto' }] },
    ],
  };
  store = createMissionStore(m);
  renderWaypointsPanel(el, store);
});

describe('painel de waypoints', () => {
  it('lista Ponto 1…n com altura', () => {
    expect(items().map((li) => li.querySelector('h4')!.textContent)).toEqual([t.pontoN(1), t.pontoN(2)]);
    expect((items()[1].querySelector('input[data-field="altitudeM"]') as HTMLInputElement).value).toBe('60');
    expect(items()[1].textContent).toContain(t.acaoFoto);
  });

  it('muda a altura de um ponto; inválido marca o campo e mantém', () => {
    const input = items()[0].querySelector('input[data-field="altitudeM"]') as HTMLInputElement;
    typeIn(input, '75,5');
    expect(store.get().waypoints[0].altitudeM).toBe(75.5);
    typeIn(input, '2');
    expect(input.classList.contains('invalido')).toBe(true);
    expect(store.get().waypoints[0].altitudeM).toBe(75.5);
  });

  it('ponto acima de 120 m mostra aviso', () => {
    typeIn(items()[0].querySelector('input[data-field="altitudeM"]') as HTMLInputElement, '130');
    expect((items()[0].querySelector('.aviso') as HTMLElement).hidden).toBe(false);
  });

  it('adiciona ações com valor padrão e edita o valor', () => {
    addAction(items()[0], 'girar');
    addAction(items()[0], 'esperar');
    addAction(items()[0], 'inclinarCamera');
    addAction(items()[0], 'iniciarGravacao');
    expect(store.get().waypoints[0].actions).toEqual([
      { type: 'girar', value: 0 },
      { type: 'esperar', value: 2 },
      { type: 'inclinarCamera', value: -90 },
      { type: 'iniciarGravacao' },
    ]);
    const vals = items()[0].querySelectorAll('input[data-field="acao"]');
    expect(vals).toHaveLength(3);
    typeIn(vals[0] as HTMLInputElement, '90');
    typeIn(vals[1] as HTMLInputElement, '5,5');
    typeIn(vals[2] as HTMLInputElement, '-45');
    expect(store.get().waypoints[0].actions.slice(0, 3)).toEqual([
      { type: 'girar', value: 90 },
      { type: 'esperar', value: 5.5 },
      { type: 'inclinarCamera', value: -45 },
    ]);
    typeIn(vals[2] as HTMLInputElement, '10');
    expect((vals[2] as HTMLInputElement).classList.contains('invalido')).toBe(true);
    typeIn(vals[1] as HTMLInputElement, '301');
    expect((vals[1] as HTMLInputElement).classList.contains('invalido')).toBe(true);
    expect(store.get().waypoints[0].actions[1]).toEqual({ type: 'esperar', value: 5.5 });
  });

  it('remove ação e remove ponto', () => {
    btn(items()[1], t.botaoRemoverAcao).click();
    expect(store.get().waypoints[1].actions).toEqual([]);
    btn(items()[0], t.botaoRemoverPonto).click();
    expect(store.get().waypoints).toHaveLength(1);
    expect(store.get().waypoints[0].altitudeM).toBe(60);
    expect(items()).toHaveLength(1);
    expect(items()[0].querySelector('h4')!.textContent).toBe(t.pontoN(1));
  });

  it('sem pontos mostra dica; acompanha pontos adicionados pelo mapa', () => {
    store.update((m) => ({ ...m, waypoints: [] }));
    expect(el.textContent).toContain(t.semPontos);
    store.update((m) => ({ ...m, waypoints: [{ pos: [0, 0], altitudeM: 48, actions: [] }] }));
    expect(items()).toHaveLength(1);
  });

  it('fica escondido fora do modo Waypoints', () => {
    store.update((m) => ({ ...m, mode: 'area' }));
    expect(el.hidden).toBe(true);
    store.update((m) => ({ ...m, mode: 'waypoints' }));
    expect(el.hidden).toBe(false);
  });
});
