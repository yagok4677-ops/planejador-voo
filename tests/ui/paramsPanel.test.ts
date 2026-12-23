// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderParamsPanel } from '../../src/ui/paramsPanel';
import { createMissionStore, newMission, type MissionStore } from '../../src/ui/state';
import { t } from '../../src/i18n/pt';

let el: HTMLElement;
let store: MissionStore;
const field = (name: string) => el.querySelector(`input[data-field="${name}"]`) as HTMLInputElement;
/** Digita e confirma (change = sair do campo ou Enter). */
const type = (name: string, value: string) => {
  const i = keys(name, value);
  i.dispatchEvent(new Event('change', { bubbles: true }));
  return i;
};
/** Só digita (eventos input), sem confirmar. */
const keys = (name: string, ...values: string[]) => {
  const i = field(name);
  for (const v of values) {
    i.value = v;
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return i;
};

beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
  store = createMissionStore(newMission('area'));
});

describe('painel de parâmetros', () => {
  it('mostra rótulos com unidade e os valores atuais com vírgula', () => {
    store.update((m) => ({ ...m, params: { ...m.params, speedMs: 4.5 } }));
    renderParamsPanel(el, store);
    for (const l of [t.campoAltura, t.campoSobreposicaoFrontal, t.campoSobreposicaoLateral, t.campoAngulo, t.campoCamera, t.campoVelocidade, t.campoMargem]) {
      expect(el.textContent).toContain(l);
    }
    expect(field('speedMs').value).toBe('4,5');
    expect(field('altitudeM').value).toBe('48');
    expect(field('altitudeM').inputMode).toBe('decimal');
  });

  it('digitar "3,5" na velocidade → params.speedMs === 3.5', () => {
    renderParamsPanel(el, store);
    const i = type('speedMs', '3,5');
    expect(store.get().params.speedMs).toBe(3.5);
    expect(i.classList.contains('invalido')).toBe(false);
  });

  it('digitar "abc" mantém o valor anterior e marca o campo com a classe invalido', () => {
    renderParamsPanel(el, store);
    type('speedMs', '3,5');
    const i = type('speedMs', 'abc');
    expect(store.get().params.speedMs).toBe(3.5);
    expect(i.classList.contains('invalido')).toBe(true);
    expect(i.getAttribute('aria-invalid')).toBe('true');
    type('speedMs', '4');
    expect(i.classList.contains('invalido')).toBe(false);
    expect(store.get().params.speedMs).toBe(4);
  });

  it('recusa velocidade acima de 10 m/s e fora das faixas', () => {
    renderParamsPanel(el, store);
    const cases: [string, string][] = [
      ['speedMs', '10,5'], ['speedMs', '0,4'], ['altitudeM', '4'], ['altitudeM', '501'],
      ['frontOverlapPct', '96'], ['sideOverlapPct', '-1'], ['angleDeg', '360'], ['gimbalPitchDeg', '10'],
      ['gimbalPitchDeg', '-91'], ['marginM', '201'],
    ];
    const before = store.get().params;
    for (const [f, v] of cases) expect(type(f, v).classList.contains('invalido'), `${f}=${v}`).toBe(true);
    expect(store.get().params).toEqual(before);
    type('speedMs', '10');
    expect(store.get().params.speedMs).toBe(10);
  });

  it('aceita os limites e atualiza cada parâmetro', () => {
    renderParamsPanel(el, store);
    type('altitudeM', '60');
    type('frontOverlapPct', '80');
    type('sideOverlapPct', '70,5');
    type('angleDeg', '45');
    type('gimbalPitchDeg', '-45');
    type('marginM', '10');
    expect(store.get().params).toMatchObject({ altitudeM: 60, frontOverlapPct: 80, sideOverlapPct: 70.5, angleDeg: 45, gimbalPitchDeg: -45, marginM: 10 });
  });

  it('altura acima de 120 m mostra aviso âmbar; abaixo some', () => {
    renderParamsPanel(el, store);
    const warn = el.querySelector('.aviso') as HTMLElement;
    expect(warn.hidden).toBe(true);
    type('altitudeM', '130');
    expect(store.get().params.altitudeM).toBe(130);
    expect(warn.hidden).toBe(false);
    expect(warn.textContent).toBe(t.avisoAcima120);
    type('altitudeM', '120');
    expect(warn.hidden).toBe(true);
  });

  it('atualiza os campos quando a missão muda por fora (sem mexer no campo em edição)', () => {
    renderParamsPanel(el, store);
    const other = newMission('area');
    other.params.altitudeM = 70;
    store.replace(other);
    expect(field('altitudeM').value).toBe('70');
    field('speedMs').focus();
    field('speedMs').value = '3,';
    store.update((m) => ({ ...m, params: { ...m.params, altitudeM: 80 } }));
    expect(field('speedMs').value).toBe('3,');
    expect(field('altitudeM').value).toBe('80');
  });

  it('enquanto digita só valida; nada vai para o estado antes de confirmar', () => {
    renderParamsPanel(el, store);
    const changes: number[] = [];
    store.onMissionChange((m) => changes.push(m.params.altitudeM));
    const i = keys('altitudeM', '6', '60', '600');
    expect(i.classList.contains('invalido')).toBe(true);
    expect(changes).toEqual([]);
    i.dispatchEvent(new Event('change'));
    i.dispatchEvent(new Event('blur'));
    expect(store.get().params.altitudeM).toBe(48);
    expect(i.classList.contains('invalido')).toBe(true);
    expect(changes).toEqual([]);
  });

  it('digitar 6, 60 e confirmar grava 60 (um único aviso de mudança)', () => {
    renderParamsPanel(el, store);
    const changes: number[] = [];
    store.onMissionChange((m) => changes.push(m.params.altitudeM));
    const i = keys('altitudeM', '6', '60');
    expect(i.classList.contains('invalido')).toBe(false);
    expect(store.get().params.altitudeM).toBe(48);
    i.dispatchEvent(new Event('change'));
    expect(store.get().params.altitudeM).toBe(60);
    expect(changes).toEqual([60]);
  });

  it('velocidade: digitar 1 e 15 e confirmar não deixa 1 m/s gravado', () => {
    renderParamsPanel(el, store);
    const i = keys('speedMs', '1', '15');
    i.dispatchEvent(new Event('change'));
    expect(store.get().params.speedMs).toBe(4); // padrão da área: 4,0 m/s (fotos a cada 2 s)
    expect(i.classList.contains('invalido')).toBe(true);
  });

  it('órbita: campos de raio, pontos e anéis extras; desativados sem centro', () => {
    store.replace(newMission('orbita'));
    renderParamsPanel(el, store);
    expect(field('radiusM').disabled).toBe(true);
    expect(el.textContent).toContain(t.dicaOrbitaSemCentro);
    expect(field('frontOverlapPct').closest('label')!.hidden).toBe(true);
    store.update((m) => ({ ...m, orbit: { center: [-44.2, -2.55], radiusM: 30, points: 24, extraRingAltitudesM: [] } }));
    expect(field('radiusM').disabled).toBe(false);
    type('radiusM', '55,5');
    type('points', '12');
    type('extraRingAltitudesM', '60; 80,5');
    expect(store.get().orbit).toMatchObject({ radiusM: 55.5, points: 12, extraRingAltitudesM: [60, 80.5] });
    expect(type('radiusM', '4').classList.contains('invalido')).toBe(true);
    expect(type('radiusM', '2001').classList.contains('invalido')).toBe(true);
    expect(type('points', '2').classList.contains('invalido')).toBe(true);
    expect(type('points', '361').classList.contains('invalido')).toBe(true);
    expect(type('points', '12,5').classList.contains('invalido')).toBe(true);
    expect(type('extraRingAltitudesM', '60; abc').classList.contains('invalido')).toBe(true);
    expect(store.get().orbit).toMatchObject({ radiusM: 55.5, points: 12, extraRingAltitudesM: [60, 80.5] });
    type('extraRingAltitudesM', '');
    expect(store.get().orbit!.extraRingAltitudesM).toEqual([]);
  });

  it('área: botão para apagar a área e desenhar de novo', () => {
    store.update((m) => ({ ...m, polygon: [[0, 0], [0, 1], [1, 1]] }));
    renderParamsPanel(el, store);
    const b = el.querySelector('[data-action="redesenhar"]') as HTMLButtonElement;
    expect(b.hidden).toBe(false);
    b.click();
    expect(store.get().polygon).toBeNull();
  });

  it('apagar a área zera a decolagem automática; a do usuário fica', () => {
    store.update((m) => ({ ...m, polygon: [[0, 0], [0, 1], [1, 1]] }));
    expect(store.get().takeoff).toEqual([0, 0]);
    renderParamsPanel(el, store);
    const b = el.querySelector('[data-action="redesenhar"]') as HTMLButtonElement;
    b.click();
    expect(store.get().takeoff).toBeNull();
    store.update((m) => ({ ...m, polygon: [[0, 0], [0, 1], [1, 1]], takeoff: [2, 2], takeoffAuto: false }));
    b.click();
    expect(store.get().takeoff).toEqual([2, 2]);
  });

  it('GPS: "Usar minha posição" marca a decolagem', () => {
    const geolocation = {
      getCurrentPosition: vi.fn((ok: PositionCallback) => ok({ coords: { longitude: -44.3, latitude: -2.5 } } as GeolocationPosition)),
    };
    renderParamsPanel(el, store, { geolocation });
    expect(el.textContent).toContain(t.decolagemNaoDefinida);
    const b = [...el.querySelectorAll('button')].find((x) => x.textContent === t.botaoUsarGps)!;
    b.click();
    expect(store.get().takeoff).toEqual([-44.3, -2.5]);
    expect(store.get().takeoffAuto).toBe(false);
    expect(el.textContent).toContain(t.gpsOk);
  });

  it('GPS indisponível ou negado mostra erro em pt e não muda a decolagem', () => {
    const geolocation = { getCurrentPosition: vi.fn((_ok: PositionCallback, err?: PositionErrorCallback | null) => err?.({ code: 1 } as GeolocationPositionError)) };
    renderParamsPanel(el, store, { geolocation });
    [...el.querySelectorAll('button')].find((x) => x.textContent === t.botaoUsarGps)!.click();
    expect(store.get().takeoff).toBeNull();
    expect(el.textContent).toContain(t.erroGps);
    const el2 = document.createElement('div');
    renderParamsPanel(el2, store, { geolocation: null });
    [...el2.querySelectorAll('button')].find((x) => x.textContent === t.botaoUsarGps)!.click();
    expect(el2.textContent).toContain(t.erroGps);
  });

  it('decolagem automática tem texto próprio (não parece confirmada); GPS → "marcado"; botão volta para a automática', () => {
    const geolocation = {
      getCurrentPosition: vi.fn((ok: PositionCallback) => ok({ coords: { longitude: -44.3, latitude: -2.5 } } as GeolocationPosition)),
    };
    store.update((m) => ({ ...m, polygon: [[0, 0], [0, 1], [1, 1]] }));
    expect(store.get().takeoffAuto).toBe(true);
    renderParamsPanel(el, store, { geolocation });
    const status = el.querySelector('.decolagem .dica') as HTMLElement;
    expect(status.textContent).toBe(t.decolagemAutomatica);
    expect(t.decolagemAutomatica).toBe('Decolagem automática no 1º ponto — em campo, toque em Usar minha posição (GPS) ou arraste o marcador');
    const autoBtn = el.querySelector('[data-action="decolagem-automatica"]') as HTMLButtonElement;
    expect(autoBtn.textContent).toBe(t.botaoDecolagemAutomatica);
    expect(t.botaoDecolagemAutomatica).toBe('Usar decolagem automática');
    expect(autoBtn.hidden).toBe(true); // já é automática
    [...el.querySelectorAll('button')].find((x) => x.textContent === t.botaoUsarGps)!.click();
    expect(status.textContent).toBe(t.decolagemDefinida);
    expect(autoBtn.hidden).toBe(false);
    autoBtn.click();
    expect(store.get().takeoffAuto).toBe(true);
    expect(store.get().takeoff).toEqual([0, 0]);
    expect(status.textContent).toBe(t.decolagemAutomatica);
    expect(autoBtn.hidden).toBe(true);
  });
  it('sem geometria e sem decolagem: texto de "não marcada"', () => {
    renderParamsPanel(el, store);
    expect((el.querySelector('.decolagem .dica') as HTMLElement).textContent).toBe(t.decolagemNaoDefinida);
  });
  it('intervalo de fotos no DJI Fly (área/grade dupla): 2/3/5 s, padrão 2 s, com dica; some na órbita/waypoints', () => {
    renderParamsPanel(el, store);
    const sel = el.querySelector('select[data-field="photoIntervalS"]') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['2 s', '3 s', '5 s']);
    expect(sel.value).toBe('2');
    expect(el.textContent).toContain(t.campoIntervaloFotos);
    expect(el.textContent).toContain('2 s só funciona em 12 MP; em 50 MP use 5 s — A CONFIRMAR em campo');
    sel.value = '5';
    sel.dispatchEvent(new Event('change'));
    expect(store.get().params.photoIntervalS).toBe(5);
    expect((sel.closest('label') as HTMLElement).hidden).toBe(false);
    store.update((m) => ({ ...m, mode: 'orbita' }));
    expect((sel.closest('label') as HTMLElement).hidden).toBe(true);
  });
});
