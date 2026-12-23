import { defaultParams } from '../mission/area';
import { paramsForPhotoMode } from '../mission/photoInterval';
import { t } from '../i18n/pt';
import type { MissionMode } from '../mission/types';
import type { MissionStore } from './state';

export const MODES: { mode: MissionMode; label: string }[] = [
  { mode: 'area', label: t.modoArea },
  { mode: 'gradeDupla', label: t.modoGradeDupla },
  { mode: 'orbita', label: t.modoOrbita },
  { mode: 'waypoints', label: t.modoWaypoints },
];

/**
 * Quatro botões grandes. Trocar de modo mantém a geometria (área, órbita, pontos, decolagem)
 * e os outros parâmetros; a inclinação da câmera vem do padrão do novo modo. Ao entrar em Área/Grade dupla com
 * velocidade acima do limite das fotos, a velocidade volta à padrão (paramsForPhotoMode).
 */
/** Troca o tipo de missão mantendo a geometria (mesma regra do painel de modo). */
export function changeMode(store: MissionStore, mode: MissionMode): void {
  store.update((m) =>
    m.mode === mode ? m : { ...m, mode, params: paramsForPhotoMode(mode, { ...m.params, gimbalPitchDeg: defaultParams(mode).gimbalPitchDeg }) },
  );
}

export function renderModePanel(el: HTMLElement, store: MissionStore): void {
  el.textContent = '';
  el.classList.add('painel-modo');
  const buttons = MODES.map(({ mode, label }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.mode = mode;
    b.textContent = label;
    b.addEventListener('click', () => changeMode(store, mode));
    el.append(b);
    return b;
  });
  const refresh = (): void => {
    const cur = store.get().mode;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.mode === cur));
  };
  refresh();
  store.onMissionChange(refresh);
}
