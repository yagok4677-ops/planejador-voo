import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';
import type { ActionType, Mission, WaypointAction } from '../mission/types';
import { button, numField, para, type Field } from './fields';
import type { MissionStore } from './state';

type Wp = Mission['waypoints'][number];

const ACTIONS: { type: ActionType; label: string; value?: { def: number; min: number; max: number } }[] = [
  { type: 'foto', label: t.acaoFoto },
  { type: 'girar', label: t.acaoGirar, value: { def: 0, min: 0, max: 359 } },
  { type: 'inclinarCamera', label: t.acaoInclinarCamera, value: { def: -90, min: -90, max: 0 } },
  { type: 'esperar', label: t.acaoEsperar, value: { def: 2, min: 1, max: 300 } },
  { type: 'iniciarGravacao', label: t.acaoIniciarGravacao },
  { type: 'pararGravacao', label: t.acaoPararGravacao },
];
const spec = (type: ActionType) => ACTIONS.find((a) => a.type === type)!;

/** Assinatura da estrutura (pontos e tipos de ação): só refaz a lista quando ela muda. */
const shape = (wps: Wp[]): string => wps.length + ':' + wps.map((w) => w.actions.map((a) => a.type).join(',')).join('|');

/** Lista de pontos (Ponto 1…n) com altura e ações. Só aparece no modo Waypoints. */
export function renderWaypointsPanel(el: HTMLElement, store: MissionStore): void {
  el.textContent = '';
  el.classList.add('painel-waypoints');
  const h = document.createElement('h3');
  h.textContent = t.tituloPontos;
  const empty = para('dica', t.semPontos);
  const list = document.createElement('ol');
  list.className = 'pontos';
  el.append(h, empty, list);

  let fields: Field[] = [];
  let warns: { el: HTMLElement; i: number }[] = [];
  let lastShape: string | null = null;

  const updateWp = (i: number, fn: (w: Wp) => Wp): void =>
    store.update((m) => (m.waypoints[i] ? { ...m, waypoints: m.waypoints.map((w, k) => (k === i ? fn(w) : w)) } : m));
  const updateAction = (i: number, j: number, value: number): void =>
    updateWp(i, (w) => ({ ...w, actions: w.actions.map((a, k) => (k === j ? { ...a, value } : a)) }));

  const build = (wps: Wp[]): void => {
    list.textContent = '';
    fields = [];
    warns = [];
    wps.forEach((w, i) => {
      const li = document.createElement('li');
      li.className = 'ponto';
      const title = document.createElement('h4');
      title.textContent = t.pontoN(i + 1);
      const alt = numField({
        name: 'altitudeM',
        label: t.campoAltura,
        min: 5,
        max: 500,
        read: () => store.get().waypoints[i]?.altitudeM ?? null,
        write: (v) => updateWp(i, (x) => ({ ...x, altitudeM: v })),
      });
      fields.push(alt);
      const warn = para('aviso', t.avisoAcima120);
      warns.push({ el: warn, i });
      li.append(title, alt.label, warn);

      const ul = document.createElement('ul');
      ul.className = 'acoes';
      w.actions.forEach((a, j) => {
        const row = document.createElement('li');
        const s = spec(a.type);
        if (s.value) {
          const { min, max } = s.value;
          const f = numField({
            name: 'acao',
            label: s.label,
            min,
            max,
            read: () => store.get().waypoints[i]?.actions[j]?.value ?? null,
            write: (v) => updateAction(i, j, v),
          });
          fields.push(f);
          row.append(f.label);
        } else {
          const span = document.createElement('span');
          span.textContent = s.label;
          row.append(span);
        }
        row.append(button(t.botaoRemoverAcao, () => updateWp(i, (x) => ({ ...x, actions: x.actions.filter((_, k) => k !== j) })), 'secundario'));
        ul.append(row);
      });

      const add = document.createElement('div');
      add.className = 'adicionar-acao';
      const select = document.createElement('select');
      for (const a of ACTIONS) {
        const o = document.createElement('option');
        o.value = a.type;
        o.textContent = a.label;
        select.append(o);
      }
      add.append(
        select,
        button(t.botaoAdicionarAcao, () => {
          const s = spec(select.value as ActionType);
          const action: WaypointAction = s.value ? { type: s.type, value: s.value.def } : { type: s.type };
          updateWp(i, (x) => ({ ...x, actions: [...x.actions, action] }));
        }, 'secundario'),
      );
      const remove = button(t.botaoRemoverPonto, () => store.update((m) => ({ ...m, waypoints: m.waypoints.filter((_, k) => k !== i) })), 'perigo');
      li.append(ul, add, remove);
      list.append(li);
    });
  };

  const refresh = (m: Mission): void => {
    el.hidden = m.mode !== 'waypoints';
    const s = shape(m.waypoints);
    if (s !== lastShape) {
      lastShape = s;
      build(m.waypoints);
    }
    for (const f of fields) f.refresh();
    for (const w of warns) w.el.hidden = !((m.waypoints[w.i]?.altitudeM ?? 0) > MINI5PRO.maxAltitudeM);
    empty.hidden = m.waypoints.length > 0;
  };
  refresh(store.get());
  store.onMissionChange(refresh);
}
