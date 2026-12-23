// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderExportPanel, type ExportPanelDeps } from '../../src/ui/exportPanel';
import { createMissionStore, type MissionStore } from '../../src/ui/state';
import { parseKmz } from '../../src/export/parseKmz';
import { pointKey } from '../../src/export/terrainPlan';
import { t } from '../../src/i18n/pt';
import type { LngLat, Mission } from '../../src/mission/types';
import { missionOf } from '../export/fixtures';

beforeEach(() => localStorage.clear());

const flatProbe = (zoom = 14, elev: (p: LngLat) => number = () => 0): NonNullable<ExportPanelDeps['probeTerrain']> =>
  vi.fn(async (points: LngLat[]) => ({ samples: new Map(points.map((p) => [pointKey(p), elev(p)] as [string, number])), zoom }));

function setup(m: Mission = missionOf('waypoints'), deps: Partial<ExportPanelDeps> = {}) {
  const el = document.createElement('div');
  const store: MissionStore = createMissionStore(m);
  const download = vi.fn();
  renderExportPanel(el, store, { now: () => 1_700_000_000_000, download, ...deps });
  const conferir = el.querySelector('[data-acao="conferir"]') as HTMLButtonElement;
  const run = async (): Promise<void> => {
    conferir.click();
    await vi.waitFor(() => expect(el.querySelector('.exportar-resultado')?.childElementCount ?? 0).toBeGreaterThan(0));
  };
  const boxes = () => [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-item]')];
  const baixar = () => [...el.querySelectorAll<HTMLButtonElement>('[data-baixar]')];
  const checkAll = () => boxes().forEach((b) => {
    b.checked = true;
    b.dispatchEvent(new Event('change'));
  });
  return { el, store, download, run, boxes, baixar, checkAll };
}

describe('painel Exportar', () => {
  it('banner permanente, guia do iPhone e do DJI RC 2', () => {
    const { el } = setup();
    expect(el.querySelector('.aviso-formato')?.textContent).toBe(t.bannerFormato);
    const txt = el.textContent ?? '';
    expect(txt).toContain('wayline_mission');
    expect(txt).toContain('Android/data/dji.go.v5/files/waypoint/<pasta>/<pasta>.kmz');
    expect(txt).toContain('altura de Retorno');
    expect(txt).toContain('árvores');
  });

  it('sem mapa: relevo não conferido → bloqueado, sem botão de download', async () => {
    const u = setup(missionOf('waypoints'), { probeTerrain: undefined });
    await u.run();
    expect(u.el.textContent).toContain(t.bloqueioSemRelevo);
    expect(u.el.textContent).toContain(t.relevoSemMapa);
    expect(u.baixar()).toHaveLength(0);
    expect(u.boxes()).toHaveLength(0); // com bloqueio, nada para marcar
  });

  it('relevo conferido: download só depois de marcar todo o checklist; baixa os bytes conferidos', async () => {
    const probe = flatProbe();
    const u = setup(missionOf('waypoints'), { probeTerrain: probe });
    await u.run();
    expect(probe).toHaveBeenCalledTimes(1);
    expect(u.el.textContent).toContain(t.relevoConferidoZoom('14'));
    const [b] = u.baixar();
    expect(b.textContent).toBe(t.botaoBaixarKmz('missao-parte-1.kmz'));
    expect(b.disabled).toBe(true);
    expect(u.boxes().map((x) => x.dataset.item)).toEqual(['formato', 'rth', 'rthPredefinido', 'sinalPerdido', 'bateria', 'pessoas', 'obstaculos', 'visada', 'naoSalvar', 'decolagem']);
    b.click();
    expect(u.download).not.toHaveBeenCalled();
    u.checkAll();
    expect(b.disabled).toBe(false);
    // desmarcar um volta a bloquear
    const one = u.boxes()[3];
    one.checked = false;
    one.dispatchEvent(new Event('change'));
    expect(b.disabled).toBe(true);
    u.checkAll();
    b.click();
    expect(u.download).toHaveBeenCalledTimes(1);
    const [name, bytes] = u.download.mock.calls[0] as [string, Uint8Array];
    expect(name).toBe('missao-parte-1.kmz');
    expect((await parseKmz(bytes)).points).toHaveLength(4);
  });

  it('Compartilhar o arquivo: mesma trava da conferência e o nome do código do DJI Fly', async () => {
    const share = vi.fn(async () => {});
    const u = setup(missionOf('waypoints'), { probeTerrain: flatProbe(), share, canShare: () => true });
    await u.run();
    const sh = u.el.querySelector('[data-compartilhar="1"]') as HTMLButtonElement;
    expect(sh.disabled).toBe(true);
    sh.click();
    expect(share).not.toHaveBeenCalled();
    u.checkAll();
    expect(sh.disabled).toBe(false);
    const code = u.el.querySelector('input[data-codigo="1"]') as HTMLInputElement;
    code.value = 'ABC-123';
    code.dispatchEvent(new Event('input'));
    sh.click();
    expect(share).toHaveBeenCalledTimes(1);
    const [name, bytes] = share.mock.calls[0] as unknown as [string, Uint8Array];
    expect(name).toBe('ABC-123.kmz');
    expect((await parseKmz(bytes)).points).toHaveLength(4);
  });

  it('várias partes: Compartilhar todas juntas, com a mesma trava e os nomes de cada parte', async () => {
    const shareAll = vi.fn(async () => {});
    const m = missionOf('waypoints');
    const u = setup(m, { probeTerrain: flatProbe(), shareAll, canShare: () => true, getLimits: () => ({ batteryMinutes: 30, maxWaypoints: 2, climbMs: 3 }) });
    await u.run();
    const all = u.el.querySelector('[data-compartilhar-todas]') as HTMLButtonElement | null;
    expect(all).not.toBeNull();
    expect(all!.disabled).toBe(true);
    all!.click();
    expect(shareAll).not.toHaveBeenCalled();
    u.checkAll();
    const code = u.el.querySelector('input[data-codigo="1"]') as HTMLInputElement;
    code.value = 'AAA';
    code.dispatchEvent(new Event('input'));
    all!.click();
    const files = (shareAll.mock.calls[0] as unknown as [{ name: string; bytes: Uint8Array }[]])[0];
    expect(files.length).toBeGreaterThan(1);
    expect(files[0].name).toBe('AAA.kmz');
    expect(files[1].name).toBe('missao-parte-2.kmz');
  });

  it('uma parte só: sem o botão de todas juntas', async () => {
    const u = setup(missionOf('waypoints'), { probeTerrain: flatProbe(), canShare: () => true });
    await u.run();
    expect(u.el.querySelector('[data-compartilhar-todas]')).toBeNull();
  });

  it('sem suporte a compartilhar arquivos: não mostra o botão', async () => {
    const u = setup(missionOf('waypoints'), { probeTerrain: flatProbe(), canShare: () => false });
    await u.run();
    expect(u.el.querySelector('[data-compartilhar]')).toBeNull();
  });

  it('código do DJI Fly: o arquivo sai com esse nome; código inválido mostra erro e usa o nome padrão', async () => {
    const u = setup(missionOf('waypoints'), { probeTerrain: flatProbe() });
    await u.run();
    u.checkAll();
    const input = u.el.querySelector('input[data-codigo="1"]') as HTMLInputElement;
    input.value = 'A1B2-C3';
    input.dispatchEvent(new Event('input'));
    expect(u.baixar()[0].textContent).toBe(t.botaoBaixarKmz('A1B2-C3.kmz'));
    u.baixar()[0].click();
    expect(u.download.mock.calls[0][0]).toBe('A1B2-C3.kmz');
    input.value = '../x';
    input.dispatchEvent(new Event('input'));
    expect(u.el.textContent).toContain(t.erroCodigoDjiFly);
    expect(u.baixar()[0].textContent).toBe(t.botaoBaixarKmz('missao-parte-1.kmz'));
  });

  it('zoom baixo na leitura do relevo → bloqueia com a mensagem de aproximar', async () => {
    const u = setup(missionOf('waypoints'), { probeTerrain: flatProbe(12) });
    await u.run();
    expect(u.el.textContent).toContain(t.relevoZoomBaixo);
    expect(u.el.textContent).toContain(t.bloqueioSemRelevo);
    expect(u.baixar()).toHaveLength(0);
  });

  it('aviso abaixo de 15 m: precisa da confirmação do item além do checklist', async () => {
    const m = missionOf('waypoints');
    const hill = m.waypoints[1].pos;
    const probe = flatProbe(14, (p) => (Math.abs(p[0] - hill[0]) < 0.0002 && Math.abs(p[1] - hill[1]) < 0.0002 ? 50 : 0));
    const u = setup(m, { probeTerrain: probe });
    await u.run();
    const confirm = u.boxes().filter((b) => b.dataset.item!.startsWith('abaixoMin'));
    expect(confirm.length).toBeGreaterThan(0);
    for (const b of u.boxes()) {
      if (b.dataset.item!.startsWith('abaixoMin')) continue;
      b.checked = true;
      b.dispatchEvent(new Event('change'));
    }
    expect(u.baixar()[0].disabled).toBe(true);
    u.checkAll();
    expect(u.baixar()[0].disabled).toBe(false);
  });

  it('missão importada com velocidade 50 → bloqueio com o erro de velocidade', async () => {
    const m = missionOf('waypoints');
    const u = setup({ ...m, params: { ...m.params, speedMs: 50 } }, { probeTerrain: flatProbe() });
    await u.run();
    expect(u.el.textContent).toContain(t.erroVelocidadeMax);
    expect(u.baixar()).toHaveLength(0);
  });

  it('decolagem automática → item obrigatório "Confirmei que vou decolar do ponto marcado"', async () => {
    const u = setup(missionOf('waypoints', { takeoffAuto: true }), { probeTerrain: flatProbe() });
    await u.run();
    expect(u.boxes().some((b) => b.dataset.item === 'decolagem')).toBe(true);
    expect(u.el.textContent).toContain('Confirmei que vou decolar do ponto marcado');
  });

  it('missão mudou depois da conferência: some o resultado e pede para conferir de novo', async () => {
    const u = setup(missionOf('waypoints'), { probeTerrain: flatProbe() });
    await u.run();
    expect(u.baixar()).toHaveLength(1);
    u.store.update((m) => ({ ...m, params: { ...m.params, speedMs: 6 } }));
    expect(u.baixar()).toHaveLength(0);
    expect(u.el.textContent).toContain(t.exportarMissaoMudou);
  });

  it('missão mudou DURANTE a conferência: o resultado velho é descartado', async () => {
    let release: (() => void) | null = null;
    const probe = vi.fn(
      (points: LngLat[]) =>
        new Promise<{ samples: Map<string, number>; zoom: number }>((res) => {
          release = () => res({ samples: new Map(points.map((p) => [pointKey(p), 0] as [string, number])), zoom: 14 });
        }),
    );
    const u = setup(missionOf('waypoints'), { probeTerrain: probe });
    (u.el.querySelector('[data-acao="conferir"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(release).not.toBeNull());
    u.store.update((m) => ({ ...m, params: { ...m.params, speedMs: 6 } }));
    release!();
    await new Promise((r) => setTimeout(r, 50));
    expect(u.baixar()).toHaveLength(0);
    expect(u.el.textContent).toContain(t.exportarMissaoMudou);
  });

  it('vários arquivos: uma linha por parte, nomes missao-parte-N', async () => {
    const u = setup(missionOf('orbita'), { probeTerrain: flatProbe(), getLimits: () => ({ batteryMinutes: 20, maxWaypoints: 7, climbMs: 3 }) });
    await u.run();
    const names = u.baixar().map((b) => b.textContent);
    expect(names.length).toBeGreaterThan(1);
    names.forEach((n, i) => expect(n).toBe(t.botaoBaixarKmz(`missao-parte-${i + 1}.kmz`)));
  });

  it('uma leitura de relevo por vez: mudar a missão aborta a leitura e "Conferir" só volta quando ela termina', async () => {
    let release: (() => void) | null = null;
    let signal: AbortSignal | undefined;
    const probe = vi.fn(
      (points: LngLat[], s?: AbortSignal) =>
        new Promise<{ samples: Map<string, number>; zoom: number }>((res) => {
          signal = s;
          release = () => res({ samples: new Map(points.map((p) => [pointKey(p), 0] as [string, number])), zoom: 14 });
        }),
    );
    const u = setup(missionOf('waypoints'), { probeTerrain: probe });
    const conferir = u.el.querySelector('[data-acao="conferir"]') as HTMLButtonElement;
    conferir.click();
    await vi.waitFor(() => expect(release).not.toBeNull());
    expect(conferir.disabled).toBe(true);
    conferir.click(); // desabilitado: não começa outra leitura
    u.store.update((m) => ({ ...m, params: { ...m.params, speedMs: 4.5 } }));
    expect(signal?.aborted).toBe(true);
    expect(conferir.disabled).toBe(true); // a leitura antiga ainda mexe no mapa
    conferir.click();
    expect(probe).toHaveBeenCalledTimes(1);
    release!();
    await vi.waitFor(() => expect(conferir.disabled).toBe(false));
    expect(u.baixar()).toHaveLength(0);
    expect(u.el.textContent).toContain(t.exportarMissaoMudou);
    // nova conferência funciona
    release = null;
    conferir.click();
    await vi.waitFor(() => expect(release).not.toBeNull());
    release!();
    await vi.waitFor(() => expect(u.baixar()).toHaveLength(1));
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('erro inesperado na leitura do relevo → mensagem genérica (não "Parte 1")', async () => {
    const u = setup(missionOf('waypoints'), { probeTerrain: vi.fn(async () => { throw new Error('boom'); }) });
    (u.el.querySelector('[data-acao="conferir"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(u.el.querySelector('.exportar-status')!.textContent).toBe(t.erroExportarInesperado('boom')));
    expect((u.el.querySelector('[data-acao="conferir"]') as HTMLButtonElement).disabled).toBe(false);
  });
});
