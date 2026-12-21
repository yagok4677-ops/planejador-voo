// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderPlannerSheet } from '../../src/ui/plannerSheet';
import { createMissionStore, newMission } from '../../src/ui/state';
import { t } from '../../src/i18n/pt';

const setup = () => {
  const el = document.createElement('div');
  const store = createMissionStore(newMission('area'));
  renderPlannerSheet(el, store, { geolocation: null });
  const tabBtn = (name: string) => el.querySelector(`[data-sheet-tab="${name}"]`) as HTMLButtonElement;
  const body = (name: string) => el.querySelector(`[data-sheet-body="${name}"]`) as HTMLElement;
  return { el, store, tabBtn, body };
};

describe('painel inferior do mapa', () => {
  it('abas Modo · Parâmetros · Números; só uma aberta por vez', () => {
    const { el, tabBtn, body } = setup();
    expect([...el.querySelectorAll('[data-sheet-tab]')].map((b) => b.textContent)).toEqual([t.abaModo, t.abaParametros, t.abaNumeros]);
    expect(body('modo').hidden).toBe(false);
    tabBtn('numeros').click();
    expect(body('numeros').hidden).toBe(false);
    expect(body('modo').hidden).toBe(true);
    expect(tabBtn('numeros').getAttribute('aria-selected')).toBe('true');
    expect(body('numeros').textContent).toContain(t.erroSemPoligono);
    tabBtn('parametros').click();
    expect(body('parametros').querySelector('input[data-field="speedMs"]')).not.toBeNull();
    expect(body('parametros').querySelector('.painel-waypoints')).not.toBeNull();
  });

  it('pode recolher e abrir', () => {
    const { el } = setup();
    const toggle = el.querySelector('button.alca') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.click();
    expect(el.querySelector('.sheet')!.classList.contains('recolhido')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toBe(t.mostrarPainel);
    toggle.click();
    expect(toggle.textContent).toBe(t.esconderPainel);
  });
});

describe('prévia 3D no painel', () => {
  it('monta os controles da prévia fora do conteúdo recolhível', () => {
    const el = document.createElement('div');
    const store = createMissionStore(newMission('area'));
    renderPlannerSheet(el, store, {
      geolocation: null,
      mountPreview: (box) => {
        box.className = 'teste-previa';
      },
    });
    const box = el.querySelector('.teste-previa');
    expect(box).not.toBeNull();
    expect(el.querySelector('.sheet-conteudo')!.contains(box)).toBe(false);
  });
});
