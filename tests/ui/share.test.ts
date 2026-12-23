// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { canShareFiles, missionFileName, shareBlob } from '../../src/ui/share';

describe('compartilhar arquivo', () => {
  it('com suporte: abre a janela do sistema com o nome exato', async () => {
    const share = vi.fn(async () => {});
    const nav = { canShare: () => true, share };
    const dl = vi.fn();
    expect(await shareBlob('ABC.kmz', new Blob(['x']), nav, dl)).toBe('compartilhado');
    const files = (share.mock.calls[0] as unknown as [{ files: File[] }])[0].files;
    expect(files[0].name).toBe('ABC.kmz');
    expect(dl).not.toHaveBeenCalled();
  });

  it('fechar a janela não baixa nada', async () => {
    const nav = { canShare: () => true, share: vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' }))) };
    const dl = vi.fn();
    expect(await shareBlob('a.kmz', new Blob(['x']), nav, dl)).toBe('cancelado');
    expect(dl).not.toHaveBeenCalled();
  });

  it('sem suporte: baixa o arquivo com o mesmo nome', async () => {
    const dl = vi.fn();
    expect(canShareFiles({})).toBe(false);
    expect(await shareBlob('a.kmz', new Blob(['x']), {}, dl)).toBe('baixado');
    expect(dl.mock.calls[0][0]).toBe('a.kmz');
  });

  it('nome da missão vira nome de arquivo seguro', () => {
    expect(missionFileName('Lote 3/A')).toBe('Lote 3-A.json');
    expect(missionFileName('  ')).toBe('missao.json');
  });
});
