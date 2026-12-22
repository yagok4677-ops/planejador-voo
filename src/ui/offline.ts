import { t } from '../i18n/pt';

export interface ConnectivityOpts {
  isOnline?: () => boolean;
}

/** Observa online/offline. Chama `onChange` já com o estado atual; devolve a função que para de observar. */
export function watchConnectivity(onChange: (online: boolean) => void, opts: ConnectivityOpts = {}): () => void {
  const isOnline = opts.isOnline ?? (() => navigator.onLine);
  const on = () => onChange(true);
  const off = () => onChange(false);
  window.addEventListener('online', on);
  window.addEventListener('offline', off);
  onChange(isOnline());
  return () => {
    window.removeEventListener('online', on);
    window.removeEventListener('offline', off);
  };
}

/** Faixa de aviso (escondida enquanto houver internet). */
export function renderOfflineBanner(host: HTMLElement): { set(online: boolean): void } {
  const banner = document.createElement('div');
  banner.className = 'aviso-offline';
  banner.dataset.offline = '';
  banner.setAttribute('role', 'status');
  banner.textContent = t.avisoSemInternet;
  banner.hidden = true;
  host.append(banner);
  return { set: (online) => { banner.hidden = online; } };
}
