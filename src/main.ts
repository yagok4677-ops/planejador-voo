import './style.css';
import { t } from './i18n/pt';
import { createShell } from './ui/shell';
import { getToken } from './ui/settings';

document.title = t.appTitle;
const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  createShell(app, {
    getToken,
    // mapbox-gl só é carregado quando há token (import dinâmico)
    createMap: async (el, token) => (await import('./map/map')).createMap(el, token),
  });
}
