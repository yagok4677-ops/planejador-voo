// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flightLimits, getBatteryMinutes, getToken, isValidTokenFormat, onFlightSettingsChange, renderSettings, setBatteryMinutes, setToken } from '../../src/ui/settings';
import { MINI5PRO } from '../../src/drone/mini5pro';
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

describe('tempo útil por bateria (Configurações)', () => {
  it('padrão 20 min; guarda no aparelho; fora de 5–30 ou inválido → recusa e mantém o anterior', () => {
    expect(getBatteryMinutes()).toBe(20);
    expect(setBatteryMinutes(15)).toBe(true);
    expect(localStorage.getItem('batteryMinutes')).toBe('15');
    expect(getBatteryMinutes()).toBe(15);
    for (const bad of [4.9, 31, NaN, Infinity, -10]) {
      expect(setBatteryMinutes(bad)).toBe(false);
      expect(getBatteryMinutes()).toBe(15);
    }
    expect(setBatteryMinutes(5)).toBe(true);
    expect(setBatteryMinutes(30)).toBe(true);
    expect(getBatteryMinutes()).toBe(30);
  });
  it('valor guardado corrompido ou fora da faixa → volta ao padrão', () => {
    localStorage.setItem('batteryMinutes', 'abc');
    expect(getBatteryMinutes()).toBe(20);
    localStorage.setItem('batteryMinutes', '90');
    expect(getBatteryMinutes()).toBe(20);
  });
  it('flightLimits usa a bateria configurada e os limites do drone; avisa quem escuta', () => {
    const cb = vi.fn();
    const off = onFlightSettingsChange(cb);
    setBatteryMinutes(12);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(flightLimits()).toEqual({ batteryMinutes: 12, maxWaypoints: MINI5PRO.maxWaypoints, climbMs: MINI5PRO.climbMs });
    setBatteryMinutes(99);
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    setBatteryMinutes(13);
    expect(cb).toHaveBeenCalledTimes(1);
  });
  it('campo "Tempo útil por bateria (min)": salva válido, recusa inválido com erro em pt', () => {
    const el = document.createElement('div');
    renderSettings(el, { onSaved: vi.fn() });
    const input = el.querySelector('[data-field="batteryMinutes"]') as HTMLInputElement;
    const btn = el.querySelector('[data-action="salvar-bateria"]') as HTMLButtonElement;
    const msg = el.querySelector('.msg-bateria') as HTMLElement;
    expect(el.textContent).toContain(t.rotuloBateria);
    expect(t.rotuloBateria).toBe('Tempo útil por bateria (min)');
    expect(input.value).toBe('20');
    input.value = '40';
    btn.click();
    expect(msg.textContent).toBe(t.erroBateria);
    expect(msg.classList.contains('error')).toBe(true);
    expect(getBatteryMinutes()).toBe(20);
    input.value = 'abc';
    btn.click();
    expect(msg.textContent).toBe(t.erroBateria);
    input.value = '18,5';
    btn.click();
    expect(getBatteryMinutes()).toBe(18.5);
    expect(msg.textContent).toBe(t.bateriaSalva);
    expect(msg.classList.contains('error')).toBe(false);
  });
});
