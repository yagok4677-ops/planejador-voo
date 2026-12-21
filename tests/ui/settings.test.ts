// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getToken, isValidTokenFormat, renderSettings, setToken } from '../../src/ui/settings';
import { t } from '../../src/i18n/pt';

beforeEach(() => localStorage.clear());

describe('token', () => {
  it('valida formato pk.', () => {
    expect(isValidTokenFormat('pk.abc.def')).toBe(true);
    expect(isValidTokenFormat('sk.abc')).toBe(false);
    expect(isValidTokenFormat('pk.')).toBe(false);
    expect(isValidTokenFormat('')).toBe(false);
  });
  it('guarda em localStorage mapboxToken', () => {
    expect(getToken()).toBeNull();
    setToken('pk.x');
    expect(localStorage.getItem('mapboxToken')).toBe('pk.x');
    expect(getToken()).toBe('pk.x');
  });
});

describe('renderSettings', () => {
  function setup() {
    const el = document.createElement('div');
    const onSaved = vi.fn();
    const api = renderSettings(el, { onSaved });
    const input = el.querySelector('input') as HTMLInputElement;
    const btn = el.querySelector('button') as HTMLButtonElement;
    return { el, onSaved, input, btn, api };
  }
  it('recusa sk. com mensagem e não salva', () => {
    const { el, onSaved, input, btn } = setup();
    input.value = 'sk.segredo';
    btn.click();
    expect(el.textContent).toContain(t.erroTokenFormato);
    expect(getToken()).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('salva token pk. e chama onSaved', () => {
    const { input, btn, onSaved } = setup();
    input.value = '  pk.abc.def ';
    btn.click();
    expect(getToken()).toBe('pk.abc.def');
    expect(onSaved).toHaveBeenCalledWith('pk.abc.def');
  });
  it('mostra o passo a passo e permite mensagem externa', () => {
    const { el, api } = setup();
    expect(el.textContent).toContain('mapbox.com');
    api.showMessage('olá');
    expect(el.textContent).toContain('olá');
  });
});
