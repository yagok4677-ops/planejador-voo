// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderRecommendPanel } from '../../src/ui/recommendPanel';
import { createMissionStore, newMission } from '../../src/ui/state';
import { recomendar } from '../../src/mission/recommend';
import { t } from '../../src/i18n/pt';
import { buildMission } from '../../src/mission/build';

function setup(mode: 'area' | 'orbita' = 'area') {
  const el = document.createElement('div');
  const store = createMissionStore(newMission(mode));
  renderRecommendPanel(el, store);
  const q = <T extends HTMLElement>(sel: string) => el.querySelector(sel) as T;
  const pick = (grupo: string, valor: string) => q<HTMLButtonElement>(`[data-grupo="${grupo}"] [data-valor="${valor}"]`).click();
  return { el, store, q, pick };
}

describe('assistente na aba Parâmetros', () => {
  it('começa fechado; abre ao tocar', () => {
    const { q } = setup();
    const body = q<HTMLElement>('[data-action="abrir-assistente"]').nextElementSibling as HTMLElement;
    expect(body.hidden).toBe(true);
    q<HTMLButtonElement>('[data-action="abrir-assistente"]').click();
    expect(body.hidden).toBe(false);
  });

  it('mostra a recomendação com os motivos; só muda a missão ao tocar em Aplicar', () => {
    const { el, store, q, pick } = setup();
    const before = store.get();
    pick('objetivo', 'modelo3d');
    pick('terreno', 'inclinado');
    pick('detalhe', 'alto');
    q<HTMLInputElement>('[data-field="obstaculoM"]').value = '12,5';
    q<HTMLButtonElement>('[data-action="ver-recomendacao"]').click();
    const esperado = recomendar({ objetivo: 'modelo3d', terreno: 'inclinado', detalhe: 'alto', obstaculoM: 12.5 });
    expect(el.textContent).toContain(t.recModoGradeDupla);
    expect(el.textContent).toContain(`${esperado.params.altitudeM} m de altura`);
    for (const m of esperado.motivos) expect(el.textContent).toContain(m);
    for (const a of esperado.avisos) expect(el.textContent).toContain(a);
    expect(store.get()).toBe(before);

    q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').click();
    const m = store.get();
    expect(m.mode).toBe('gradeDupla');
    expect(m.params).toMatchObject(esperado.params);
    expect(m.params.photoIntervalS).toBe(5);
    expect(el.textContent).toContain(t.recAplicadoDesenhe); // missão nova ainda sem área
    expect(q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').hidden).toBe(true);
  });

  it('mudar uma resposta ou a missão apaga a recomendação antiga (não aplica valores velhos)', () => {
    const { store, q, pick } = setup();
    q<HTMLInputElement>('[data-field="obstaculoM"]').value = '0';
    q<HTMLButtonElement>('[data-action="ver-recomendacao"]').click();
    expect(q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').hidden).toBe(false);
    pick('terreno', 'morro');
    expect(q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').hidden).toBe(true);
    q<HTMLButtonElement>('[data-action="ver-recomendacao"]').click();
    expect(q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').hidden).toBe(false);
    store.update((m) => ({ ...m, params: { ...m.params, photoIntervalS: 3 } }));
    expect(q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').hidden).toBe(true);
  });

  it('altura do obstáculo é obrigatória (vazia = erro)', () => {
    const { el, q } = setup();
    q<HTMLButtonElement>('[data-action="ver-recomendacao"]').click();
    expect(el.textContent).toContain(t.recErroObstaculo);
    expect(q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').hidden).toBe(true);
  });

  it('obstáculo sem folga possível: mostra o aviso e não oferece Aplicar', () => {
    const { el, store, q } = setup();
    const before = store.get();
    q<HTMLInputElement>('[data-field="obstaculoM"]').value = '110';
    q<HTMLButtonElement>('[data-action="ver-recomendacao"]').click();
    expect(el.textContent).toContain('Não voe em grade');
    expect(el.textContent).not.toContain('m de altura');
    expect(q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').hidden).toBe(true);
    expect(store.get()).toBe(before);
  });

  it('área desenhada pequena: baixa a altura para a rota caber (sem passar da folga)', () => {
    const { store, q } = setup();
    // quadrado de ~80 m x 80 m
    const d = 80 / 111_320;
    store.update((m) => ({ ...m, polygon: [[-44.2, -2.5], [-44.2 + d, -2.5], [-44.2 + d, -2.5 + d], [-44.2, -2.5 + d]] }));
    q<HTMLInputElement>('[data-field="obstaculoM"]').value = '0';
    q<HTMLButtonElement>('[data-action="ver-recomendacao"]').click();
    q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').click();
    const alt = store.get().params.altitudeM;
    expect(alt).toBeLessThan(recomendar({ objetivo: 'planta', terreno: 'plano', detalhe: 'normal', obstaculoM: 0 }).params.altitudeM);
    expect(alt).toBeGreaterThanOrEqual(30);
    expect(buildMission(store.get()).ok).toBe(true);
  });

  it('altura do obstáculo inválida: erro em português e nada para aplicar', () => {
    const { el, q } = setup();
    q<HTMLInputElement>('[data-field="obstaculoM"]').value = 'abc';
    q<HTMLButtonElement>('[data-action="ver-recomendacao"]').click();
    expect(el.textContent).toContain(t.recErroObstaculo);
    expect(q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').hidden).toBe(true);
  });

  it('vindo de Órbita: aplicar troca para grade (área)', () => {
    const { store, q } = setup('orbita');
    q<HTMLInputElement>('[data-field="obstaculoM"]').value = '0';
    q<HTMLButtonElement>('[data-action="ver-recomendacao"]').click();
    q<HTMLButtonElement>('[data-action="aplicar-recomendacao"]').click();
    expect(store.get().mode).toBe('area');
    expect(store.get().params.photoIntervalS).toBe(5);
  });
});
