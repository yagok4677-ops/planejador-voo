// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { watchConnectivity, renderOfflineBanner } from '../../src/ui/offline';
import { t } from '../../src/i18n/pt';

describe('watchConnectivity', () => {
  it('chama o callback já com o estado atual e a cada evento online/offline', () => {
    const cb = vi.fn();
    const stop = watchConnectivity(cb, { isOnline: () => false });
    expect(cb).toHaveBeenLastCalledWith(false);
    window.dispatchEvent(new Event('online'));
    expect(cb).toHaveBeenLastCalledWith(true);
    window.dispatchEvent(new Event('offline'));
    expect(cb).toHaveBeenLastCalledWith(false);
    stop();
    cb.mockClear();
    window.dispatchEvent(new Event('online'));
    expect(cb).not.toHaveBeenCalled();
  });
  it('usa navigator.onLine por padrão', () => {
    const cb = vi.fn();
    watchConnectivity(cb)();
    expect(cb).toHaveBeenCalledWith(navigator.onLine);
  });
});

describe('renderOfflineBanner', () => {
  it('mostra t.avisoSemInternet só quando offline', () => {
    const host = document.createElement('div');
    const api = renderOfflineBanner(host);
    const banner = host.querySelector('[data-offline]') as HTMLElement;
    expect(banner.textContent).toBe(t.avisoSemInternet);
    api.set(false);
    expect(banner.hidden).toBe(false);
    expect(banner.getAttribute('role')).toBe('status');
    api.set(true);
    expect(banner.hidden).toBe(true);
  });
});
