import { canShareFiles, shareBlob, shareBlobs } from './share';
import { t } from '../i18n/pt';
import { prepareExport, planParts, type ExportPlan } from '../export/exportCheck';
import { canDownload, type GateItem } from '../export/gate';
import { PROBE_MIN_ZOOM, elevationLookup, terrainQueryPoints } from '../export/terrainPlan';
import { cleanKmzCode, kmzFileName } from '../export/wpml';
import type { LngLat } from '../mission/types';
import type { FlightLimits } from './derive';
import { button, para } from './fields';
import { fmtMinutesNum } from './format';
import { flightLimits, onFlightSettingsChange } from './settings';
import type { MissionStore } from './state';

/** Cotas lidas do mapa (src/map/terrainProbe.ts). null = mapa indisponível. */
export interface TerrainProbe {
  samples: ReadonlyMap<string, number | null>;
  /** Menor zoom em que as cotas foram lidas (null = nenhuma leitura). */
  zoom: number | null;
}

export interface ExportPanelDeps {
  getLimits?: () => FlightLimits;
  /**
   * Lê as cotas do relevo nas posições pedidas (ausente = sem mapa). O painel chama uma por vez; `signal` é abortado
   * quando a missão muda (a leitura deve parar e devolver a câmera).
   */
  probeTerrain?: (points: LngLat[], signal?: AbortSignal) => Promise<TerrainProbe | null>;
  now?: () => number;
  download?: (name: string, bytes: Uint8Array) => void;
  /** Compartilhar o arquivo (AirDrop, WhatsApp, Arquivos). Padrão: janela do sistema. */
  share?: (name: string, bytes: Uint8Array) => Promise<unknown>;
  /** Compartilhar todas as partes juntas. Padrão: janela do sistema com todos os arquivos. */
  shareAll?: (files: { name: string; bytes: Uint8Array }[]) => Promise<unknown>;
  /** O aparelho sabe compartilhar arquivos? Padrão: canShareFiles(). */
  canShare?: () => boolean;
}

function defaultDownload(name: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.google-earth.kmz' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function list(tag: 'ol' | 'ul', items: readonly string[]): HTMLElement {
  const el = document.createElement(tag);
  for (const s of items) {
    const li = document.createElement('li');
    li.textContent = s;
    el.append(li);
  }
  return el;
}

function heading(text: string, level: 'h2' | 'h3' = 'h3'): HTMLElement {
  const h = document.createElement(level);
  h.textContent = text;
  return h;
}

function guide(): HTMLElement {
  const sec = document.createElement('section');
  sec.className = 'exportar-guia';
  sec.append(
    heading(t.guiaExportarTitulo),
    para('', t.guiaExportarIntro),
    heading(t.guiaIphoneTitulo),
    list('ol', t.guiaIphonePassos),
    heading(t.guiaRc2Titulo),
    list('ol', t.guiaRc2Passos),
    heading(t.guiaDiferencasTitulo),
    list('ul', t.guiaDiferencas),
    heading(t.guiaEscadaTitulo),
    list('ol', t.guiaEscada),
  );
  return sec;
}

/**
 * Aba Exportar: banner permanente (formato não conferido), botão "Conferir rota e preparar arquivos",
 * bloqueios, confirmações por aviso, checklist pré-voo, uma linha por parte (código do DJI Fly + Baixar)
 * e o guia. Toda conferência refaz a missão salva (exportCheck.ts); qualquer mudança invalida o resultado.
 */
export function renderExportPanel(el: HTMLElement, store: MissionStore, deps: ExportPanelDeps = {}): void {
  const getLimits = deps.getLimits ?? flightLimits;
  const now = deps.now ?? (() => Date.now());
  const download = deps.download ?? defaultDownload;
  const share =
    deps.share ?? ((name: string, bytes: Uint8Array) => shareBlob(name, new Blob([bytes as BlobPart], { type: 'application/vnd.google-earth.kmz' })));
  const shareOk = (deps.canShare ?? (() => canShareFiles()))();
  const shareAll =
    deps.shareAll ??
    ((files: { name: string; bytes: Uint8Array }[]) =>
      shareBlobs(files.map((f) => ({ name: f.name, blob: new Blob([f.bytes as BlobPart], { type: 'application/vnd.google-earth.kmz' }) }))));

  el.textContent = '';
  el.classList.add('painel-exportar');
  const banner = para('aviso-formato', t.bannerFormato);
  banner.setAttribute('role', 'alert');
  const conferir = button(t.botaoConferirExportar, () => void run(), 'primary');
  conferir.dataset.acao = 'conferir';
  const status = para('exportar-status');
  status.setAttribute('role', 'status');
  const result = document.createElement('div');
  result.className = 'exportar-resultado';
  el.append(heading(t.tituloExportar, 'h2'), banner, conferir, status, result, guide());

  let runId = 0;
  /** Conferência em andamento (id) ou 0. */
  let activeRun = 0;
  let hadResult = false;
  /** Leitura de relevo em andamento: só uma por vez (ela mexe na câmera do mapa). */
  let probing: Promise<unknown> | null = null;
  let abortProbe: AbortController | null = null;

  const syncButton = (): void => {
    conferir.disabled = probing !== null || activeRun !== 0;
  };

  /** Missão/configurações mudaram: descarta o resultado (e a conferência em andamento) e aborta a leitura. */
  function invalidate(): void {
    const running = activeRun !== 0;
    runId++;
    activeRun = 0;
    abortProbe?.abort();
    if (hadResult || running) {
      result.textContent = '';
      status.textContent = t.exportarMissaoMudou;
      hadResult = false;
    }
    syncButton(); // "Conferir" só volta quando a leitura abortada terminar
  }
  store.onMissionChange(invalidate);
  onFlightSettingsChange(invalidate);

  async function run(): Promise<void> {
    if (probing !== null || activeRun !== 0) return;
    const id = ++runId;
    activeRun = id;
    syncButton();
    result.textContent = '';
    hadResult = false;
    status.textContent = t.conferindo;
    const m = store.get();
    const limits = getLimits();
    let ground: (p: LngLat) => number | null = () => null;
    let note: string = t.relevoSemMapa;
    try {
      const pp = planParts(m, limits);
      if (pp.ok && m.takeoff && deps.probeTerrain) {
        const ac = new AbortController();
        abortProbe = ac;
        const pending = deps.probeTerrain(terrainQueryPoints(pp.parts, m.takeoff), ac.signal);
        probing = pending;
        let probe: TerrainProbe | null;
        try {
          probe = await pending;
        } finally {
          probing = null;
          if (abortProbe === ac) abortProbe = null;
        }
        if (id !== runId || ac.signal.aborted) return;
        if (probe && probe.zoom !== null && probe.zoom >= PROBE_MIN_ZOOM) {
          ground = elevationLookup(probe.samples);
          note = t.relevoConferidoZoom(String(Math.floor(probe.zoom)));
        } else if (probe) {
          note = t.relevoZoomBaixo; // relevo grosseiro: não vale como conferência (bloqueia por semRelevo)
        }
      }
      const plan = await prepareExport(m, limits, ground, { nowMs: now() });
      if (id !== runId) return;
      status.textContent = '';
      render(plan, note);
    } catch (e) {
      if (id !== runId) return;
      status.textContent = t.erroExportarInesperado(e instanceof Error ? e.message : String(e));
    } finally {
      if (activeRun === id) activeRun = 0;
      syncButton();
    }
  }

  function render(plan: ExportPlan, note: string): void {
    result.textContent = '';
    hadResult = true;
    result.append(para('dica exportar-relevo', note));
    const checked = new Set<string>();
    const downloadButtons: HTMLButtonElement[] = [];
    const hint = para('dica', t.dicaBaixarBloqueado);

    const refresh = (): void => {
      const ok = canDownload(plan.gate, checked);
      for (const b of downloadButtons) b.disabled = !ok;
      hint.hidden = ok;
    };

    if (plan.gate.blocks.length > 0) {
      const box = document.createElement('div');
      box.className = 'exportar-bloqueios';
      box.setAttribute('role', 'alert');
      box.append(heading(t.tituloBloqueios), list('ul', plan.gate.blocks));
      result.append(box);
    }

    const checkboxes = (title: string, items: GateItem[], cls: string): void => {
      if (items.length === 0) return;
      const box = document.createElement('fieldset');
      box.className = cls;
      const legend = document.createElement('legend');
      legend.textContent = title;
      box.append(legend);
      for (const item of items) {
        const label = document.createElement('label');
        label.className = 'exportar-item';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.item = item.id;
        cb.addEventListener('change', () => {
          if (cb.checked) checked.add(item.id);
          else checked.delete(item.id);
          refresh();
        });
        label.append(cb, document.createTextNode(` ${item.text}`));
        box.append(label);
      }
      result.append(box);
    };
    // com bloqueio não há o que confirmar: primeiro corrigir
    if (plan.gate.blocks.length === 0) {
      checkboxes(t.tituloConfirmacoes, plan.gate.confirmations, 'exportar-confirmacoes');
      checkboxes(t.tituloChecklist, plan.gate.checklist, 'exportar-checklist');
    }

    if (plan.files.length > 0) {
      const box = document.createElement('div');
      box.className = 'exportar-arquivos';
      box.append(heading(t.tituloArquivos));
      const allNames: { name: () => string; bytes: Uint8Array }[] = [];
      for (const f of plan.files) {
        const row = document.createElement('div');
        row.className = 'exportar-parte';
        const label = document.createElement('label');
        label.textContent = t.rotuloCodigoDjiFly;
        const input = document.createElement('input');
        input.type = 'text';
        input.autocomplete = 'off';
        input.autocapitalize = 'off';
        input.spellcheck = false;
        input.dataset.codigo = String(f.number);
        label.append(input);
        const err = para('erro erro-codigo');
        err.hidden = true;
        const name = (): string => kmzFileName(input.value, f.number);
        allNames.push({ name, bytes: f.bytes });
        const b = button(t.botaoBaixarKmz(name()), () => {
          if (!canDownload(plan.gate, checked)) return;
          download(name(), f.bytes);
        }, 'primary');
        b.dataset.baixar = String(f.number);
        input.addEventListener('input', () => {
          const bad = input.value.trim() !== '' && cleanKmzCode(input.value) === null;
          err.textContent = bad ? t.erroCodigoDjiFly : '';
          err.hidden = !bad;
          b.textContent = t.botaoBaixarKmz(name());
        });
        downloadButtons.push(b);
        const extra: HTMLElement[] = [];
        if (shareOk) {
          // mesma trava do baixar: só depois de marcar a conferência
          const sh = button(t.botaoCompartilharKmz, () => {
            if (!canDownload(plan.gate, checked)) return;
            void share(name(), f.bytes).catch(() => {});
          }, 'secundario');
          sh.dataset.compartilhar = String(f.number);
          downloadButtons.push(sh);
          extra.push(sh, para('dica', t.dicaCompartilharKmz));
        }
        row.append(para('', t.linhaParte(f.number, f.total, f.waypoints, fmtMinutesNum(f.minutes))), label, para('dica', t.dicaCodigoDjiFly), err, b, ...extra);
        box.append(row);
      }
      if (shareOk && plan.files.length > 1) {
        // todas as partes numa janela só (ex.: salvar as duas na pasta do atalho), com a mesma trava
        const all = button(t.botaoCompartilharTodas(plan.files.length), () => {
          if (!canDownload(plan.gate, checked)) return;
          void shareAll(allNames.map((x) => ({ name: x.name(), bytes: x.bytes }))).catch(() => {});
        }, 'primary');
        all.dataset.compartilharTodas = '';
        downloadButtons.push(all);
        box.append(all, para('dica', t.dicaCompartilharTodas));
      }
      box.append(hint);
      result.append(box);
    }
    refresh();
  }
}
