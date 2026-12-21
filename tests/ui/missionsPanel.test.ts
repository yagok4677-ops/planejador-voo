// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderMissionsPanel, type MissionsPanelDeps } from '../../src/ui/missionsPanel';
import { createMissionStore, newMission, type MissionStore } from '../../src/ui/state';
import { exportMissionJson } from '../../src/store/db';
import { t } from '../../src/i18n/pt';
import type { Mission } from '../../src/mission/types';

const flush = () => new Promise((r) => setTimeout(r, 0));
let el: HTMLElement;
let store: MissionStore;
let saved: Mission[];
let deps: MissionsPanelDeps;
const rows = () => [...el.querySelectorAll('li.missao')] as HTMLElement[];
const btn = (scope: HTMLElement, text: string) => [...scope.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;

beforeEach(async () => {
  el = document.createElement('div');
  document.body.append(el);
  const atual = { ...newMission('area'), name: 'Atual', updatedAt: 300 };
  const velha = { ...newMission('orbita', new Date(2026, 0, 2, 3, 4)), name: 'Velha', updatedAt: 100 };
  saved = [atual, velha];
  store = createMissionStore(atual);
  deps = {
    list: vi.fn(async () => [...saved].sort((a, b) => b.updatedAt - a.updatedAt)),
    save: vi.fn(async (m: Mission) => { saved = [...saved.filter((x) => x.id !== m.id), m]; }),
    remove: vi.fn(async (id: string) => { saved = saved.filter((x) => x.id !== id); }),
    onOpen: vi.fn(),
    confirm: vi.fn(() => true),
    prompt: vi.fn(() => 'Nome novo'),
    download: vi.fn(),
  };
  await renderMissionsPanel(el, store, deps).refresh();
});

describe('painel de missões', () => {
  it('lista nome, modo e data; a aberta vem marcada', () => {
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain('Atual');
    expect(rows()[0].textContent).toContain(t.missaoAtual);
    expect(rows()[1].textContent).toContain('Velha');
    expect(rows()[1].textContent).toContain(t.modoOrbita);
    expect(rows()[1].textContent).toMatch(/\d\d\/\d\d\/\d{4} \d\d:\d\d/);
  });

  it('abrir troca a missão aberta e chama onOpen', () => {
    btn(rows()[1], t.botaoAbrir).click();
    expect(store.get().name).toBe('Velha');
    expect(deps.onOpen).toHaveBeenCalled();
  });

  it('renomear a aberta muda a missão no estado; outra é salva direto', async () => {
    btn(rows()[0], t.botaoRenomear).click();
    expect(store.get().name).toBe('Nome novo');
    (deps.prompt as ReturnType<typeof vi.fn>).mockReturnValue('Outra');
    btn(rows()[1], t.botaoRenomear).click();
    await flush();
    expect(saved.find((m) => m.mode === 'orbita')!.name).toBe('Outra');
    expect(rows()[1].textContent).toContain('Outra');
  });

  it('renomear cancelado ou vazio não muda nada', () => {
    (deps.prompt as ReturnType<typeof vi.fn>).mockReturnValue(null);
    btn(rows()[0], t.botaoRenomear).click();
    (deps.prompt as ReturnType<typeof vi.fn>).mockReturnValue('   ');
    btn(rows()[0], t.botaoRenomear).click();
    expect(store.get().name).toBe('Atual');
  });

  it('apagar pede confirmação', async () => {
    (deps.confirm as ReturnType<typeof vi.fn>).mockReturnValue(false);
    btn(rows()[1], t.botaoApagar).click();
    await flush();
    expect(deps.remove).not.toHaveBeenCalled();
    (deps.confirm as ReturnType<typeof vi.fn>).mockReturnValue(true);
    btn(rows()[1], t.botaoApagar).click();
    await flush();
    expect(deps.confirm).toHaveBeenLastCalledWith(t.confirmarApagar('Velha'));
    expect(saved.map((m) => m.name)).toEqual(['Atual']);
    expect(rows()).toHaveLength(1);
  });

  it('apagar a missão aberta abre uma missão nova', async () => {
    const id = store.get().id;
    btn(rows()[0], t.botaoApagar).click();
    await flush();
    expect(deps.remove).toHaveBeenCalledWith(id);
    expect(store.get().id).not.toBe(id);
    expect(store.get().polygon).toBeNull();
  });

  it('Nova missão abre uma missão vazia', () => {
    const id = store.get().id;
    btn(el, t.botaoNovaMissao).click();
    expect(store.get().id).not.toBe(id);
    expect(deps.onOpen).toHaveBeenCalled();
  });

  it('Exportar baixa o .json da missão aberta', () => {
    btn(el, t.botaoExportarJson).click();
    expect(deps.download).toHaveBeenCalledWith('Atual.json', exportMissionJson(store.get()));
  });

  it('Importar arquivo válido salva e abre; inválido mostra erro em pt e não salva', async () => {
    const input = el.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toContain('.json');
    const pick = async (text: string) => {
      Object.defineProperty(input, 'files', { value: [new File([text], 'm.json', { type: 'application/json' })], configurable: true });
      input.dispatchEvent(new Event('change'));
      await flush();
      await flush();
    };
    const src = { ...newMission('waypoints'), name: 'Fora' };
    await pick(exportMissionJson(src));
    expect(store.get().name).toBe('Fora' + t.sufixoImportada);
    expect(store.get().id).not.toBe(src.id);
    expect(deps.save).toHaveBeenCalledWith(store.get());
    expect(el.textContent).toContain(t.missaoImportada);
    const n = (deps.save as ReturnType<typeof vi.fn>).mock.calls.length;
    const before = store.get();
    await pick('{ quebrado');
    expect(el.textContent).toContain(t.erroArquivoInvalido);
    expect(store.get()).toBe(before);
    expect((deps.save as ReturnType<typeof vi.fn>).mock.calls.length).toBe(n);
  });
});
