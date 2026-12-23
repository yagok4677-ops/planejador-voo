// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flightLimits, getBatteryMinutes, getToken, isValidTokenFormat, onFlightSettingsChange, renderSettings, setBatteryMinutes, setToken } from '../../src/ui/settings';
import { MINI5PRO } from '../../src/drone/mini5pro';
import { getGoogleKey } from '../../src/map/googleSatellite';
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
    expect(onSaved).toHaveBeenCalledWith('pk.abc.def', true);
  });
  it('um botão Salvar só: salva token, chave do Google e bateria juntos', () => {
    const { el, input, onSaved } = setup();
    expect(el.querySelectorAll('button')).toHaveLength(1);
    const g = el.querySelector('[data-field="googleKey"]') as HTMLInputElement;
    const b = el.querySelector('[data-field="batteryMinutes"]') as HTMLInputElement;
    input.value = 'pk.um';
    g.value = 'AIza' + 'c'.repeat(35);
    b.value = '25';
    (el.querySelector('[data-action="salvar"]') as HTMLButtonElement).click();
    expect(getToken()).toBe('pk.um');
    expect(getGoogleKey()).toBe('AIza' + 'c'.repeat(35));
    expect(getBatteryMinutes()).toBe(25);
    expect(el.textContent).toContain(t.configSalva);
    expect(onSaved).toHaveBeenLastCalledWith('pk.um', true);
    // salvar de novo sem mudar token/chave: avisa que nada mudou no mapa
    b.value = '22';
    (el.querySelector('[data-action="salvar"]') as HTMLButtonElement).click();
    expect(getBatteryMinutes()).toBe(22);
    expect(onSaved).toHaveBeenLastCalledWith('pk.um', false);
    // apagar a chave do Google conta como mudança
    g.value = '';
    (el.querySelector('[data-action="salvar"]') as HTMLButtonElement).click();
    expect(getGoogleKey()).toBeNull();
    expect(onSaved).toHaveBeenLastCalledWith('pk.um', true);
  });
  it('qualquer campo inválido: mostra o erro e não salva nada', () => {
    const { el, input, onSaved } = setup();
    const g = el.querySelector('[data-field="googleKey"]') as HTMLInputElement;
    const b = el.querySelector('[data-field="batteryMinutes"]') as HTMLInputElement;
    const save = el.querySelector('[data-action="salvar"]') as HTMLButtonElement;
    input.value = 'pk.ok';
    g.value = 'AIza-curta';
    save.click();
    expect(el.textContent).toContain(t.erroGoogleFormato);
    expect(getToken()).toBeNull();
    g.value = '';
    b.value = '45';
    save.click();
    expect(el.textContent).toContain(t.erroBateria);
    expect(getToken()).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('sem token: salva a bateria e não abre o mapa', () => {
    const { el, onSaved } = setup();
    (el.querySelector('[data-field="batteryMinutes"]') as HTMLInputElement).value = '12';
    (el.querySelector('[data-action="salvar"]') as HTMLButtonElement).click();
    expect(getBatteryMinutes()).toBe(12);
    expect(getToken()).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('apagar o token já salvo não é permitido (erro, nada muda)', () => {
    setToken('pk.salvo');
    const { el, input, onSaved } = setup();
    input.value = '';
    (el.querySelector('[data-action="salvar"]') as HTMLButtonElement).click();
    expect(el.textContent).toContain(t.erroTokenFormato);
    expect(getToken()).toBe('pk.salvo');
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('passo a passo da chave do Google usa o endereço deste app', () => {
    const { el } = setup();
    expect(el.textContent).toContain(`${location.origin}/*`);
    expect(el.textContent).toContain('Map Tiles API');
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
    const btn = el.querySelector('[data-action="salvar"]') as HTMLButtonElement;
    const msg = el.querySelector('.msg') as HTMLElement;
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
    expect(msg.textContent).toBe(t.configSalva);
    expect(msg.classList.contains('error')).toBe(false);
  });
});

describe('armazenamento cheio/bloqueado', () => {
  it('setToken e o tempo de bateria não lançam: devolvem falha e a tela mostra erro em pt', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      expect(setToken('pk.x')).toBe(false);
      expect(setBatteryMinutes(15)).toBe(false);
      const el = document.createElement('div');
      const onSaved = vi.fn();
      renderSettings(el, { onSaved });
      (el.querySelector('input') as HTMLInputElement).value = 'pk.abc';
      (el.querySelector('button') as HTMLButtonElement).click();
      expect(el.textContent).toContain(t.erroSalvarConfig);
      expect(onSaved).not.toHaveBeenCalled();
      (el.querySelector('input') as HTMLInputElement).value = '';
      const b = el.querySelector('[data-field="batteryMinutes"]') as HTMLInputElement;
      b.value = '15';
      (el.querySelector('[data-action="salvar"]') as HTMLButtonElement).click();
      expect(el.querySelector('.msg')!.textContent).toBe(t.erroSalvarConfig);
    } finally {
      spy.mockRestore();
    }
  });
});
