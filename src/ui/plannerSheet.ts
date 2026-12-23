import { t } from '../i18n/pt';
import { renderModePanel } from './modePanel';
import { renderParamsPanel, type ParamsPanelDeps } from './paramsPanel';
import { renderRecommendPanel } from './recommendPanel';
import type { GroundCheck } from './groundCheck';
import type { MissionStore } from './state';
import { renderStatsPanel } from './statsPanel';
import { renderWaypointsPanel } from './waypointsPanel';

export type SheetTab = 'modo' | 'parametros' | 'numeros';

export interface PlannerSheetDeps extends ParamsPanelDeps {
  /** Monta os controles da prévia 3D (ficam visíveis mesmo com o painel recolhido). */
  mountPreview?: (el: HTMLElement) => void;
  /** Conferência de altura sobre o terreno (publicada pela prévia, mostrada em Números). */
  groundCheck?: GroundCheck;
  /** Começa aberto (padrão true). A tela de voo começa fechado e abre por "Ajustes". */
  startOpen?: boolean;
}

export interface PlannerSheetApi {
  /** Abre o painel na aba indicada. */
  open(tab: SheetTab): void;
}

/** Painel inferior recolhível sobre o mapa: Modo · Parâmetros · Números. */
export function renderPlannerSheet(container: HTMLElement, store: MissionStore, deps: PlannerSheetDeps = {}): PlannerSheetApi {
  const sheet = document.createElement('div');
  sheet.className = 'sheet';

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'alca';
  const tabs = document.createElement('div');
  tabs.className = 'sheet-abas';
  tabs.setAttribute('role', 'tablist');
  const content = document.createElement('div');
  content.className = 'sheet-conteudo';

  const defs: { name: SheetTab; label: string }[] = [
    { name: 'modo', label: t.abaModo },
    { name: 'parametros', label: t.abaParametros },
    { name: 'numeros', label: t.abaNumeros },
  ];
  const bodies = new Map<SheetTab, HTMLElement>();
  const buttons = new Map<SheetTab, HTMLButtonElement>();
  for (const { name, label } of defs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.sheetTab = name;
    b.setAttribute('role', 'tab');
    b.textContent = label;
    b.addEventListener('click', () => {
      select(name);
      setOpen(true);
    });
    tabs.append(b);
    buttons.set(name, b);
    const body = document.createElement('div');
    body.dataset.sheetBody = name;
    content.append(body);
    bodies.set(name, body);
  }

  renderModePanel(bodies.get('modo')!, store);
  const params = document.createElement('div');
  const wps = document.createElement('div');
  const assistente = document.createElement('div');
  bodies.get('parametros')!.append(assistente, params, wps);
  renderRecommendPanel(assistente, store);
  renderParamsPanel(params, store, deps);
  renderWaypointsPanel(wps, store);
  renderStatsPanel(bodies.get('numeros')!, store, { groundCheck: deps.groundCheck });

  function select(name: SheetTab): void {
    for (const [n, b] of bodies) b.hidden = n !== name;
    for (const [n, b] of buttons) b.setAttribute('aria-selected', String(n === name));
  }
  let open = true;
  function setOpen(v: boolean): void {
    open = v;
    sheet.classList.toggle('recolhido', !open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? t.esconderPainel : t.mostrarPainel;
  }
  toggle.addEventListener('click', () => setOpen(!open));

  const preview = document.createElement('div');
  deps.mountPreview?.(preview);

  sheet.append(toggle, preview, tabs, content);
  container.append(sheet);
  select('modo');
  setOpen(deps.startOpen ?? true);
  return {
    open(tab) {
      select(tab);
      setOpen(true);
    },
  };
}
