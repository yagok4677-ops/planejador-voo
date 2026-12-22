import { describe, expect, test, vi } from 'vitest';
import { createGroundCheck, groundSignature, groundStatus } from '../../src/ui/groundCheck';
import type { FlightPath, LngLat } from '../../src/mission/types';

const a: LngLat = [-44.2, -2.55];
const b: LngLat = [-44.199, -2.55];
const part = (alt = 48): FlightPath => ({
  points: [
    { pos: a, altitudeM: alt, headingDeg: null, gimbalPitchDeg: -90, actions: [] },
    { pos: b, altitudeM: alt, headingDeg: null, gimbalPitchDeg: -90, actions: [] },
  ],
  photoIntervalM: null,
});

describe('conferência de altura sobre o terreno (estado da prévia)', () => {
  test('assinatura muda com a rota, a altura, a divisão ou a decolagem', () => {
    const s = groundSignature([part()], a);
    expect(groundSignature([part()], a)).toBe(s);
    expect(groundSignature([part(60)], a)).not.toBe(s);
    expect(groundSignature([part(), part()], a)).not.toBe(s);
    expect(groundSignature([part()], b)).not.toBe(s);
    expect(groundSignature([part()], null)).not.toBe(s);
  });
  test('nunca conferida → naoConferida; conferida para a mesma rota → ok / avisos; rota mudou → naoConferida', () => {
    const gc = createGroundCheck();
    const sig = groundSignature([part()], a);
    expect(groundStatus(gc.get(), sig)).toEqual({ kind: 'naoConferida' });
    gc.publish(sig, 0);
    expect(groundStatus(gc.get(), sig)).toEqual({ kind: 'ok' });
    gc.publish(sig, 3);
    expect(groundStatus(gc.get(), sig)).toEqual({ kind: 'avisos', n: 3 });
    expect(groundStatus(gc.get(), groundSignature([part(60)], a))).toEqual({ kind: 'naoConferida' });
    gc.clear();
    expect(groundStatus(gc.get(), sig)).toEqual({ kind: 'naoConferida' });
  });
  test('avisa quem escuta', () => {
    const gc = createGroundCheck();
    const cb = vi.fn();
    const off = gc.onChange(cb);
    gc.publish('x', 1);
    gc.clear();
    expect(cb).toHaveBeenCalledTimes(2);
    off();
    gc.publish('y', 0);
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
