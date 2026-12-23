import './style.css';
import { t } from './i18n/pt';
import type { Mission } from './mission/types';
import { exportMissionJson, listMissions, saveMission } from './store/db';
import { startAutosave } from './ui/autosave';
import { renderMissionsPanel } from './ui/missionsPanel';
import { renderPlannerSheet } from './ui/plannerSheet';
import { renderFlightBar } from './ui/flightBar';
import { missionFileName, shareText } from './ui/share';
import { renderInstallHint } from './ui/installHint';
import { renderOfflineBanner, watchConnectivity } from './ui/offline';
import { renderPreviewControls, type PreviewBackend } from './ui/previewControls';
import { renderExportPanel } from './ui/exportPanel';
import type { Map as MapboxMap } from 'mapbox-gl';
import { createGroundCheck } from './ui/groundCheck';
import { getToken } from './ui/settings';
import { getGoogleKey } from './map/googleSatellite';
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
  let previewBackend: PreviewBackend | null = null;
  let mapInstance: MapboxMap | null = null;

  const shell = createShell(app, {
    getToken,
    // mapbox-gl e o desenho só são carregados quando há token (import dinâmico)
    createMap: async (el, token) => {
      const [{ createMap }, { attachDraw }, { createPreviewBackend }, { attachGoogleImagery }] = await Promise.all([
        import('./map/map'),
        import('./map/draw'),
        import('./map/preview3d'),
        import('./map/imagery'),
      ]);
      const map = createMap(el, token, missionAnchor(store.get()));
      // foto de satélite do Google (opcional): só com chave salva neste aparelho
      const googleKey = getGoogleKey();
      // (ligada logo após criar o mapa, antes do style.load)
      if (googleKey) attachGoogleImagery(map, googleKey, {});
      attachDraw(map, store);
      previewBackend = createPreviewBackend(map);
      mapInstance = map;
      return map;
    },
  });

  // a prévia 3D confere a altura sobre o terreno; o painel de números mostra se foi conferida
  const groundCheck = createGroundCheck();
  // tela de voo no estilo Map Pilot: ajustes no alto, resumo + Salvar/Compartilhar embaixo; o resto em "Ajustes"
  const sheet = renderPlannerSheet(shell.panel('mapa'), store, { groundCheck, startOpen: false });
  renderFlightBar(shell.panel('mapa'), store, {
    groundCheck,
    save: saveMission,
    openMore: (tab) => sheet.open(tab),
    onShareKmz: () => shell.select('exportar'),
    shareMission: (m) => shareText(missionFileName(m.name), exportMissionJson(m), 'application/json'),
    mountPreview: (el) => renderPreviewControls(el, store, { getBackend: () => previewBackend, groundCheck }),
  });
  const offline = renderOfflineBanner(shell.panel('mapa'));
  watchConnectivity((online) => offline.set(online));
  renderInstallHint(shell.panel('mapa'));
  let probeLock: Promise<unknown> = Promise.resolve();
  // Exportar: a leitura do relevo precisa do mapa visível — troca para a aba Mapa durante a leitura e volta
  renderExportPanel(shell.panel('exportar'), store, {
    probeTerrain: (points, signal) => {
      // trava: uma leitura por vez (cada uma mexe na câmera do mapa)
      const next = probeLock.then(async () => {
        const map = mapInstance;
        if (!map || signal?.aborted) return null;
        const { probeTerrain } = await import('./map/terrainProbe');
        shell.select('mapa');
        try {
          map.resize();
          return await probeTerrain(map, points, signal);
        } finally {
          shell.select('exportar');
        }
      });
      probeLock = next.catch(() => null);
      return next;
    },
  });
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
