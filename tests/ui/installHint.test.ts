// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { renderInstallHint, shouldShowInstallHint } from '../../src/ui/installHint';
import { t } from '../../src/i18n/pt';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const CHROME_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36';

beforeEach(() => localStorage.clear());

describe('shouldShowInstallHint', () => {
  it('mostra no Safari do iPhone fora do modo standalone', () => {
    expect(shouldShowInstallHint({ userAgent: IPHONE, standalone: false })).toBe(true);
  });
  it('não mostra em standalone (navigator.standalone ou display-mode)', () => {
    expect(shouldShowInstallHint({ userAgent: IPHONE, standalone: true })).toBe(false);
    expect(shouldShowInstallHint({ userAgent: IPHONE, standalone: false, displayModeStandalone: true })).toBe(false);
  });
  it('não mostra fora do Safari do iOS', () => {
    expect(shouldShowInstallHint({ userAgent: ANDROID, standalone: false })).toBe(false);
    expect(shouldShowInstallHint({ userAgent: CHROME_IOS, standalone: false })).toBe(false);
    expect(shouldShowInstallHint({ userAgent: IPAD_DESKTOP, standalone: false })).toBe(false);
  });
  it('não mostra de novo depois de fechada', () => {
    localStorage.setItem('dicaInstalarVista', '1');
    expect(shouldShowInstallHint({ userAgent: IPHONE, standalone: false })).toBe(false);
  });
});

describe('renderInstallHint', () => {
  it('mostra o texto e o botão fechar grava o flag e remove a dica', () => {
    const host = document.createElement('div');
    const el = renderInstallHint(host, { userAgent: IPHONE, standalone: false });
    expect(el).not.toBeNull();
    expect(host.textContent).toContain(t.dicaInstalar);
    (host.querySelector('button') as HTMLButtonElement).click();
    expect(host.querySelector('[data-install-hint]')).toBeNull();
    expect(localStorage.getItem('dicaInstalarVista')).toBe('1');
    expect(renderInstallHint(host, { userAgent: IPHONE, standalone: false })).toBeNull();
  });
  it('não renderiza nada onde não se aplica', () => {
    const host = document.createElement('div');
    expect(renderInstallHint(host, { userAgent: ANDROID, standalone: false })).toBeNull();
    expect(host.children.length).toBe(0);
  });
});
