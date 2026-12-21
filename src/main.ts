import './style.css';
import { t } from './i18n/pt';
import type { Mission } from './mission/types';
import { listMissions, saveMission } from './store/db';
import { startAutosave } from './ui/autosave';
import { renderMissionsPanel } from './ui/missionsPanel';
import { renderPlannerSheet } from './ui/plannerSheet';
import { getToken } from './ui/settings';
import { createShell } from './ui/shell';
import { createMissionStore, missionAnchor, newMission } from './ui/state';

document.title = t.appTitle;

async function start(app: HTMLElement): Promise<void> {
  let initial: Mission;
  try {
    initial = (await listMissions())[0] ?? newMission();
  } catch {
    initial = newMission(); // IndexedDB indisponível: segue com missão nova
  }
  const store = createMissionStore(initial);

  const shell = createShell(app, {
    getToken,
    // mapbox-gl e o desenho só são carregados quando há token (import dinâmico)
    createMap: async (el, token) => {
      const [{ createMap }, { attachDraw }] = await Promise.all([import('./map/map'), import('./map/draw')]);
      const map = createMap(el, token, missionAnchor(store.get()));
      attachDraw(map, store);
      return map;
    },
  });

  renderPlannerSheet(shell.panel('mapa'), store);
  const missions = renderMissionsPanel(shell.panel('missoes'), store, { onOpen: () => shell.select('mapa') });
  void missions.refresh();

  const autosave = startAutosave(store, saveMission, {
    onSaved: () => void missions.refresh(),
    onError: () => missions.show(t.erroSalvar, true),
  });
  window.addEventListener('pagehide', () => void autosave.flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void autosave.flush();
  });
}

const app = document.querySelector<HTMLDivElement>('#app');
if (app) void start(app);
