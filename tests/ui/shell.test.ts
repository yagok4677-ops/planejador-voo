// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createShell, type MapLike } from '../../src/ui/shell';
import { t } from '../../src/i18n/pt';

function fakeMap() {
  const handlers: Record<string, (e: unknown) => void> = {};
  const map: MapLike = {
    on: (ev, cb) => { handlers[ev] = cb as (e: unknown) => void; },
    resize: vi.fn(),
  };
  return { map, handlers };
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const tab = (root: HTMLElement, name: string) => root.querySelector(`[data-tab="${name}"]`) as HTMLButtonElement;
const panel = (root: HTMLElement, name: string) => root.querySelector(`section[data-panel="${name}"]`) as HTMLElement;

let root: HTMLElement;
beforeEach(() => { localStorage.clear(); root = document.createElement('div'); document.body.append(root); });

describe('shell', () => {
  it('sem token abre em Configurações com aviso; Missões e Exportar funcionam sem mapa', async () => {
    const createMap = vi.fn();
    createShell(root, { getToken: () => null, createMap });
    expect(tab(root, 'config').getAttribute('aria-selected')).toBe('true');
    expect(panel(root, 'config').hidden).toBe(false);
    expect(panel(root, 'config').textContent).toContain(t.avisoSemToken);
    tab(root, 'missoes').click();
    expect(panel(root, 'missoes').hidden).toBe(false);
    expect(panel(root, 'config').hidden).toBe(true);
    tab(root, 'exportar').click();
    expect(panel(root, 'exportar').hidden).toBe(false);
    expect(createMap).not.toHaveBeenCalled();
  });

  it('tem as 4 abas em pt na ordem', () => {
    createShell(root, { getToken: () => null, createMap: vi.fn() });
    const labels = [...root.querySelectorAll('nav button')].map((b) => b.textContent);
    expect(labels).toEqual([t.tabMapa, t.tabMissoes, t.tabExportar, t.tabConfig]);
  });

  it('com token cria o mapa uma única vez, mesmo trocando de abas', async () => {
    const { map } = fakeMap();
    const createMap = vi.fn().mockResolvedValue(map);
    createShell(root, { getToken: () => 'pk.ok', createMap });
    await flush();
    expect(tab(root, 'mapa').getAttribute('aria-selected')).toBe('true');
    for (const n of ['config', 'mapa', 'missoes', 'mapa', 'exportar', 'mapa']) tab(root, n).click();
    await flush();
    expect(createMap).toHaveBeenCalledTimes(1);
    expect(createMap.mock.calls[0][1]).toBe('pk.ok');
    expect(panel(root, 'mapa').contains(createMap.mock.calls[0][0])).toBe(true);
    expect(map.resize).toHaveBeenCalled();
  });

  it('erro 401 do mapa mostra erroTokenInvalido e vai para Configurações', async () => {
    const { map, handlers } = fakeMap();
    createShell(root, { getToken: () => 'pk.ruim', createMap: vi.fn().mockResolvedValue(map) });
    await flush();
    handlers.error({ error: { status: 401, message: 'Unauthorized' } });
    expect(tab(root, 'config').getAttribute('aria-selected')).toBe('true');
    expect(panel(root, 'config').textContent).toContain(t.erroTokenInvalido);
  });

  it('também trata 403 e mensagem Unauthorized; ignora outros erros', async () => {
    for (const err of [{ status: 403 }, { message: 'Unauthorized: bad token' }]) {
      const r = document.createElement('div');
      const { map, handlers } = fakeMap();
      createShell(r, { getToken: () => 'pk.x', createMap: vi.fn().mockResolvedValue(map) });
      await flush();
      handlers.error({ error: { status: 404, message: 'tile not found' } });
      expect(tab(r, 'mapa').getAttribute('aria-selected')).toBe('true');
      handlers.error({ error: err });
      expect(tab(r, 'config').getAttribute('aria-selected')).toBe('true');
    }
  });

  it('erro de token aparece uma vez só: outros erros de tile não roubam a tela de novo', async () => {
    const { map, handlers } = fakeMap();
    createShell(root, { getToken: () => 'pk.x', createMap: vi.fn().mockResolvedValue(map) });
    await flush();
    handlers.error({ error: { status: 401 } });
    expect(tab(root, 'config').getAttribute('aria-selected')).toBe('true');
    tab(root, 'mapa').click();
    handlers.error({ error: { status: 401 } });
    handlers.error({ error: { status: 403 } });
    expect(tab(root, 'mapa').getAttribute('aria-selected')).toBe('true');
    expect(panel(root, 'config').textContent).toContain(t.erroTokenInvalido);
  });

  it('salvar um token novo libera o aviso de token de novo', async () => {
    const second = fakeMap();
    const createMap = vi.fn().mockRejectedValueOnce(new Error('webgl')).mockResolvedValueOnce(second.map);
    createShell(root, { getToken: () => 'pk.x', createMap });
    await flush();
    const input = panel(root, 'config').querySelector('input') as HTMLInputElement;
    input.value = 'pk.outro';
    (panel(root, 'config').querySelector('button') as HTMLButtonElement).click();
    await flush();
    second.handlers.error({ error: { status: 401 } });
    expect(tab(root, 'config').getAttribute('aria-selected')).toBe('true');
    expect(panel(root, 'config').textContent).toContain(t.erroTokenInvalido);
  });

  it('salvar token válido sem mapa cria o mapa e abre a aba Mapa', async () => {
    const { map } = fakeMap();
    const createMap = vi.fn().mockResolvedValue(map);
    createShell(root, { getToken: () => null, createMap });
    const input = panel(root, 'config').querySelector('input') as HTMLInputElement;
    input.value = 'pk.novo.token';
    (panel(root, 'config').querySelector('button') as HTMLButtonElement).click();
    await flush();
    expect(createMap).toHaveBeenCalledTimes(1);
    expect(tab(root, 'mapa').getAttribute('aria-selected')).toBe('true');
  });

  it('recusa da foto do Google não é tratada como token do Mapbox recusado', async () => {
    const { map, handlers } = fakeMap();
    createShell(root, { getToken: () => 'pk.x', createMap: vi.fn().mockResolvedValue(map) });
    await flush();
    handlers.error({ sourceId: 'google-satellite', error: { status: 403 } });
    expect(tab(root, 'mapa').getAttribute('aria-selected')).toBe('true');
    expect(panel(root, 'config').textContent).not.toContain(t.erroTokenInvalido);
  });

  it('salvar sem mudar token/chave não recarrega; depois de token recusado, salvar recarrega (tentar de novo)', async () => {
    const { map, handlers } = fakeMap();
    const reload = vi.fn();
    createShell(root, { getToken: () => 'pk.mesmo', createMap: vi.fn().mockResolvedValue(map), reload });
    await flush();
    localStorage.setItem('mapboxToken', 'pk.mesmo');
    const save = () => (panel(root, 'config').querySelector('[data-action="salvar"]') as HTMLButtonElement).click();
    (panel(root, 'config').querySelector('input') as HTMLInputElement).value = 'pk.mesmo';
    save();
    expect(reload).not.toHaveBeenCalled();
    handlers.error({ error: { status: 403 } });
    save();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('salvar enquanto o mapa ainda carrega não cria um segundo mapa', async () => {
    let resolve!: (m: unknown) => void;
    const createMap = vi.fn(() => new Promise((r) => { resolve = r; }));
    createShell(root, { getToken: () => 'pk.x', createMap: createMap as never });
    (panel(root, 'config').querySelector('input') as HTMLInputElement).value = 'pk.y';
    (panel(root, 'config').querySelector('[data-action="salvar"]') as HTMLButtonElement).click();
    expect(localStorage.getItem('mapboxToken')).toBe('pk.y');
    expect(createMap).toHaveBeenCalledTimes(1);
    resolve(fakeMap().map);
    await flush();
  });

  it('salvar token com mapa já existente recarrega a página', async () => {
    const { map } = fakeMap();
    const reload = vi.fn();
    const createMap = vi.fn().mockResolvedValue(map);
    createShell(root, { getToken: () => 'pk.velho', createMap, reload });
    await flush();
    tab(root, 'config').click();
    const input = panel(root, 'config').querySelector('input') as HTMLInputElement;
    input.value = 'pk.novo';
    (panel(root, 'config').querySelector('button') as HTMLButtonElement).click();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(createMap).toHaveBeenCalledTimes(1);
  });

  it('falha ao criar o mapa mostra erroMapaCarga em Configurações sem derrubar o app', async () => {
    createShell(root, { getToken: () => 'pk.x', createMap: vi.fn().mockRejectedValue(new Error('webgl')) });
    await flush();
    expect(panel(root, 'config').textContent).toContain(t.erroMapaCarga);
    expect(tab(root, 'missoes')).toBeTruthy();
  });
});
