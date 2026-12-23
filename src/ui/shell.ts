import { t } from '../i18n/pt';
import { isGoogleError } from '../map/googleSatellite';
import { renderSettings, type SettingsApi } from './settings';

/** Interface mínima do mapa usada pelo shell (permite injetar um falso nos testes). */
export interface MapLike {
  on(event: 'error', cb: (e: unknown) => void): unknown;
  resize(): unknown;
  remove?(): void;
}

export interface ShellDeps {
  getToken: () => string | null;
  createMap: (el: HTMLElement, token: string) => Promise<MapLike>;
  reload?: () => void;
}

export interface Shell {
  select(tab: TabName): void;
  panel(tab: TabName): HTMLElement;
}

export type TabName = 'mapa' | 'missoes' | 'exportar' | 'config';

const TABS: { name: TabName; label: string }[] = [
  { name: 'mapa', label: t.tabMapa },
  { name: 'missoes', label: t.tabMissoes },
  { name: 'exportar', label: t.tabExportar },
  { name: 'config', label: t.tabConfig },
];

function isAuthError(e: unknown): boolean {
  // recusa da foto do Google não é problema do token do Mapbox (a camada do Google cuida disso)
  if (isGoogleError(e)) return false;
  const err = (e as { error?: { status?: number; message?: string } } | null)?.error;
  if (!err) return false;
  if (err.status === 401 || err.status === 403) return true;
  const m = err.message ?? '';
  return m.includes('401') || /unauthorized/i.test(m);
}

export function createShell(root: HTMLElement, deps: ShellDeps): Shell {
  root.textContent = '';
  root.classList.add('shell');
  const reload = deps.reload ?? (() => location.reload());

  const main = document.createElement('main');
  const nav = document.createElement('nav');
  nav.setAttribute('role', 'tablist');
  const panels = new Map<TabName, HTMLElement>();
  const buttons = new Map<TabName, HTMLButtonElement>();

  for (const { name, label } of TABS) {
    const sec = document.createElement('section');
    sec.dataset.panel = name;
    sec.hidden = true;
    panels.set(name, sec);
    main.append(sec);

    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.tab = name;
    b.setAttribute('role', 'tab');
    b.textContent = label;
    b.addEventListener('click', () => select(name));
    buttons.set(name, b);
    nav.append(b);
  }
  root.append(main, nav);

  const mapPanel = panels.get('mapa')!;
  const mapEl = document.createElement('div');
  mapEl.className = 'map';
  mapPanel.append(mapEl);

  const placeholder = (name: TabName, title: string, text: string) => {
    const p = panels.get(name)!;
    const h = document.createElement('h2');
    h.textContent = title;
    const para = document.createElement('p');
    para.textContent = text;
    p.append(h, para);
  };
  placeholder('missoes', t.tituloMissoes, t.placeholderMissoes);
  placeholder('exportar', t.tituloExportar, t.placeholderExportar);

  let map: MapLike | null = null;
  let mapRequested = false;
  /** O mapa está sendo criado (não criar outro em cima). */
  let loading = false;
  /** O aviso de token recusado aparece uma vez só (até salvar outro token). */
  let tokenErrorShown = false;
  let current: TabName = 'config';

  function select(name: TabName): void {
    current = name;
    for (const [n, sec] of panels) sec.hidden = n !== name;
    for (const [n, b] of buttons) b.setAttribute('aria-selected', String(n === name));
    if (name === 'mapa' && map) map.resize();
  }

  function startMap(token: string): void {
    if (mapRequested) return;
    mapRequested = true;
    select('mapa');
    loading = true;
    deps
      .createMap(mapEl, token)
      .then((m) => {
        loading = false;
        map = m;
        m.on('error', (e) => {
          if (isAuthError(e) && !tokenErrorShown) {
            tokenErrorShown = true;
            fail(t.erroTokenInvalido);
          }
        });
        if (current === 'mapa') m.resize();
      })
      .catch(() => {
        loading = false;
        fail(t.erroMapaCarga);
      });
  }

  function fail(text: string): void {
    settings.showMessage(text, true);
    select('config');
  }

  const settings: SettingsApi = renderSettings(panels.get('config')!, {
    onSaved: (token, changed) => {
      // só recarrega se mudou token/chave ou se o token tinha sido recusado (tentar de novo)
      const retry = tokenErrorShown;
      tokenErrorShown = false;
      if (map) {
        if (changed || retry) reload();
      } else if (!loading) {
        // sem mapa e sem carga em andamento (nunca abriu ou falhou): tenta abrir
        mapRequested = false;
        startMap(token);
      }
    },
  });

  const token = deps.getToken();
  if (token) startMap(token);
  else {
    settings.showMessage(t.avisoSemToken, false);
    select('config');
  }

  return { select, panel: (n) => panels.get(n)! };
}
