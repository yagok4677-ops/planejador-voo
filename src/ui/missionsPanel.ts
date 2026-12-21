import { t } from '../i18n/pt';
import { deleteMission, exportMissionJson, importMissionJson, listMissions, saveMission } from '../store/db';
import type { Mission, MissionMode } from '../mission/types';
import { button, para } from './fields';
import { fmtDateTime } from './format';
import { newMission, syncAutoTakeoff, type MissionStore } from './state';

export interface MissionsPanelDeps {
  list?: () => Promise<Mission[]>;
  save?: (m: Mission) => Promise<void>;
  remove?: (id: string) => Promise<void>;
  /** Chamado depois de abrir/criar/importar uma missão (ex.: ir para a aba Mapa). */
  onOpen?: () => void;
  confirm?: (text: string) => boolean;
  prompt?: (text: string, value: string) => string | null;
  download?: (filename: string, text: string) => void;
}

const MODE_LABEL: Record<MissionMode, string> = {
  area: t.modoArea,
  gradeDupla: t.modoGradeDupla,
  orbita: t.modoOrbita,
  waypoints: t.modoWaypoints,
};

function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Nome de arquivo seguro a partir do nome da missão. */
const fileName = (name: string): string => (name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'missao') + '.json';

export function renderMissionsPanel(
  el: HTMLElement,
  store: MissionStore,
  deps: MissionsPanelDeps = {},
): { refresh(): Promise<void>; show(text: string, isError?: boolean): void } {
  const list = deps.list ?? listMissions;
  const save = deps.save ?? saveMission;
  const remove = deps.remove ?? deleteMission;
  const onOpen = deps.onOpen ?? (() => {});
  const ask = deps.confirm ?? ((s: string) => window.confirm(s));
  const promptFn = deps.prompt ?? ((s: string, v: string) => window.prompt(s, v));
  const download = deps.download ?? downloadText;

  el.textContent = '';
  el.classList.add('painel-missoes');
  const h = document.createElement('h2');
  h.textContent = t.tituloMissoes;
  const msg = para('msg');
  msg.setAttribute('role', 'status');
  const show = (text: string, isError = false): void => {
    msg.textContent = text;
    msg.classList.toggle('error', isError);
  };

  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  const actions = document.createElement('div');
  actions.className = 'acoes-missoes';
  actions.append(
    button(t.botaoNovaMissao, () => open(newMission()), 'primary'),
    button(t.botaoExportarJson, () => {
      const m = store.get();
      download(fileName(m.name), exportMissionJson(m));
    }, 'secundario'),
    button(t.botaoImportarJson, () => file.click(), 'secundario'),
    file,
  );
  const ul = document.createElement('ul');
  ul.className = 'missoes';
  el.append(h, actions, msg, ul);

  let saved: Mission[] = [];

  function open(m: Mission): void {
    store.replace(m);
    render();
    onOpen();
  }

  async function refresh(): Promise<void> {
    try {
      saved = await list();
    } catch {
      saved = [];
    }
    render();
  }

  function render(): void {
    const cur = store.get();
    const items = [cur, ...saved.filter((m) => m.id !== cur.id)];
    ul.textContent = '';
    if (items.length === 0) ul.append(para('dica', t.semMissoes));
    for (const m of items) {
      const isCur = m.id === cur.id;
      const li = document.createElement('li');
      li.className = 'missao';
      const name = document.createElement('strong');
      name.textContent = m.name + (isCur ? ` ${t.missaoAtual}` : '');
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = `${MODE_LABEL[m.mode] ?? ''} · ${fmtDateTime(new Date(m.updatedAt))}`;
      const row = document.createElement('div');
      row.className = 'acoes';
      if (!isCur) row.append(button(t.botaoAbrir, () => open(m), 'primary'));
      row.append(
        button(t.botaoRenomear, () => {
          const novo = promptFn(t.perguntaNovoNome, m.name)?.trim();
          if (!novo) return;
          if (isCur) {
            store.update((x) => ({ ...x, name: novo }));
            render();
          } else {
            void save({ ...m, name: novo, updatedAt: Date.now() }).then(refresh, () => show(t.erroSalvar, true));
          }
        }, 'secundario'),
        button(t.botaoApagar, () => {
          if (!ask(t.confirmarApagar(m.name))) return;
          // troca a aberta ANTES de apagar, para o salvamento automático não recriar a apagada
          if (isCur) store.replace(newMission());
          void remove(m.id).then(refresh, refresh);
        }, 'perigo'),
      );
      li.append(name, meta, row);
      ul.append(li);
    }
  }

  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    let text: string;
    try {
      text = await f.text();
    } catch {
      show(t.erroArquivoInvalido, true);
      return;
    }
    const r = importMissionJson(text);
    if (!r.ok) {
      show(r.error, true);
      return;
    }
    // salva já com a decolagem automática corrigida (igual ao que vai ser aberto)
    const mission = syncAutoTakeoff(r.mission);
    try {
      await save(mission);
    } catch {
      show(t.erroSalvar, true);
      return;
    }
    show(t.missaoImportada);
    open(mission);
    await refresh();
  });

  store.onMissionChange(render);
  render();
  return { refresh, show };
}
