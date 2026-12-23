/**
 * Compartilhar um arquivo pela janela do sistema (AirDrop, WhatsApp, Arquivos…). Onde o navegador não sabe
 * compartilhar arquivos (ex.: alguns navegadores de computador), baixa o arquivo do jeito normal.
 */
export interface ShareNav {
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: { files: File[]; title?: string }) => Promise<void>;
}

/** O navegador sabe compartilhar arquivos? */
export function canShareFiles(nav: ShareNav = navigator as ShareNav): boolean {
  if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  try {
    return nav.canShare({ files: [new File([''], 'teste.kmz', { type: 'application/octet-stream' })] });
  } catch {
    return false;
  }
}

function download(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Compartilha (ou baixa) o arquivo com exatamente esse nome. Fechar a janela de compartilhar não é erro.
 * Devolve 'compartilhado', 'baixado' ou 'cancelado'.
 */
export async function shareBlob(
  name: string,
  blob: Blob,
  nav: ShareNav = navigator as ShareNav,
  dl: (name: string, blob: Blob) => void = download,
): Promise<'compartilhado' | 'baixado' | 'cancelado'> {
  const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
  if (canShareFiles(nav) && nav.canShare!({ files: [file] })) {
    try {
      await nav.share!({ files: [file], title: name });
      return 'compartilhado';
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') return 'cancelado';
      dl(name, blob); // falhou por outro motivo: baixa
      return 'baixado';
    }
  }
  dl(name, blob);
  return 'baixado';
}

/** Compartilha vários arquivos numa janela só (ex.: todas as partes da missão). Sem suporte, baixa um por um. */
export async function shareBlobs(
  items: { name: string; blob: Blob }[],
  nav: ShareNav = navigator as ShareNav,
  dl: (name: string, blob: Blob) => void = download,
): Promise<'compartilhado' | 'baixado' | 'cancelado'> {
  const files = items.map((i) => new File([i.blob], i.name, { type: i.blob.type || 'application/octet-stream' }));
  if (canShareFiles(nav) && nav.canShare!({ files })) {
    try {
      await nav.share!({ files });
      return 'compartilhado';
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') return 'cancelado';
    }
  }
  for (const i of items) dl(i.name, i.blob);
  return 'baixado';
}

export async function shareText(name: string, text: string, type: string): Promise<void> {
  await shareBlob(name, new Blob([text], { type }));
}

/** Nome de arquivo seguro para a missão (mesma regra do painel Missões). */
export const missionFileName = (name: string): string => (name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'missao') + '.json';
